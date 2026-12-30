//! La porte des IA : un serveur MCP en « code mode », comme celui de Cloudflare.
//!
//! Deux outils seulement. `search` lit la description de l'API, `execute` lance le code que l'IA écrit contre elle.
//! Tout un appel tient dans une transaction : si le code échoue, rien n'est gardé.
//!
//! Le protocole est sans session (version 2026-07-28). Les versions à poignée de main (`initialize`) marchent aussi.

pub mod api;
pub mod bac;

use laravel::http::{HeaderMap, Method, StatusCode};
use laravel::prelude::*;
use laravel::db;
use serde_json::{Value, json};
use tokio::sync::{Semaphore, mpsc};

use self::api::Api;
use self::bac::Resultat;
use crate::acces::Visiteur;
use crate::jetons::{self, Jeton};

const ACTUELLE: &str = "2026-07-28";
const ANCIENNES: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SPEC: &str = include_str!("spec.json");
const LONGUEUR: usize = 24_000;
/// Deux codes à la fois au plus : le site reste rapide pour la famille.
static PLACES: Semaphore = Semaphore::const_new(2);

const CONSIGNES: &str = "L’arbre généalogique d’une famille. Avant d’ajouter quelqu’un, cherche s’il y est déjà. \
N’invente rien : mets « doute: true » sur un lien pas prouvé, laisse vide ce que tu ne sais pas, et note d’où vient l’information dans « notes » ou dans une source. \
Rien ne se supprime ici, et l’administrateur peut annuler tout ce que tu fais.";

const CHERCHER: &str = "Lit la description de l’API de l’arbre avec du code JavaScript, sans toucher à l’arbre. À faire avant `execute` si tu ne connais pas un champ.\n\n\
`await codemode.spec()` rend le document OpenAPI : `paths` et `components.schemas`.\n\n\
Exemple :\nasync () => { const s = await codemode.spec(); return s.paths['/personnes'].post; }";

const EXECUTER: &str = "Lance du code JavaScript contre l’API de l’arbre, dans un bac à sable sans réseau ni fichiers.\n\n\
`await codemode.request({ method, path, query?, body? })` rend la réponse, ou lance une erreur avec un message clair.\n\
- GET /personnes { q?, branche?, ne_entre?, sans?, limite?, page? }\n\
- GET /personnes/{id} : la fiche et la famille\n\
- POST /personnes { prenoms, nom?, sexe?, naissance?, naissance_lieu?, mort?, mort_lieu?, metier?, notes?, lien?: { genre: 'parent'|'enfant'|'conjoint'|'fratrie', personne: id, autre_parent?: id, doute?: true, marie?: true } }\n\
- PATCH /personnes/{id} : seulement les champs à changer\n\
- POST /liens { genre, personne: id, avec: id } : deux personnes déjà là\n\
- PATCH /unions/{id} { type: 'mariage'|'couple', date?, lieu? }\n\
- POST /sources { titre, type?, source?, url?, description?, personnes: [id] }\n\
- GET /branches\n\
Les dates s’écrivent en français : « 12 mars 1950 », « vers 1920 », « avant 1900 ».\n\n\
Tout l’appel est gardé ou annulé d’un bloc : si le code lance une erreur, rien ne reste. Avec `essai: true`, le code tourne pour de vrai puis tout est défait.\n\n\
Exemple :\nasync () => {\n  const { personnes } = await codemode.request({ path: '/personnes', query: { q: 'louis dupont' } });\n  const pere = personnes[0];\n  return codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'Jeanne Marie', nom: 'Dupont', sexe: 'F', naissance: 'vers 1905', lien: { genre: 'enfant', personne: pere.id } } });\n}";

fn outils() -> Value {
    json!([
        {
            "name": "search",
            "title": "Lire le mode d’emploi",
            "description": CHERCHER,
            "inputSchema": { "type": "object", "properties": { "code": { "type": "string", "description": "Une fonction fléchée async qui lit codemode.spec()" } }, "required": ["code"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true, "openWorldHint": false }
        },
        {
            "name": "execute",
            "title": "Lire et compléter l’arbre",
            "description": EXECUTER,
            "inputSchema": { "type": "object", "properties": {
                "code": { "type": "string", "description": "Une fonction fléchée async qui appelle codemode.request()" },
                "essai": { "type": "boolean", "default": false, "description": "true : tout est défait à la fin, pour vérifier avant." }
            }, "required": ["code"], "additionalProperties": false },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }
        }
    ])
}

fn erreur(statut: u16, id: &Value, code: i32, message: impl Into<String>, data: Option<Value>) -> Response {
    let mut e = json!({ "code": code, "message": message.into() });
    if let Some(d) = data {
        e["data"] = d;
    }
    Json(json!({ "jsonrpc": "2.0", "id": id, "error": e })).with_status(statut).into_response()
}

/// Une page d'un autre site ne doit pas pouvoir parler à l'arbre depuis le navigateur de quelqu'un.
fn origine_bonne(request: &Request) -> bool {
    let Some(origine) = request.header("origin") else { return true };
    let site = laravel::config().app.url.to_string();
    let hote = request.header("host").unwrap_or("");
    origine.trim_end_matches('/') == site.trim_end_matches('/') || origine.split_once("://").is_some_and(|(_, h)| h == hote)
}

fn decoder(entete: &str) -> String {
    match entete.strip_prefix("=?base64?").and_then(|t| t.strip_suffix("?=")) {
        // Nos outils ont des noms simples : une valeur codée ne peut pas correspondre, sauf si elle l'est pour rien.
        Some(t) => ["search", "execute"].into_iter().find(|n| (*n == "search" && t == "c2VhcmNo") || (*n == "execute" && t == "ZXhlY3V0ZQ==")).unwrap_or("").to_owned(),
        None => entete.to_owned(),
    }
}

/// La version parlée par ce client, ou la réponse à lui faire. `true` : version sans session.
fn version(entetes: &HeaderMap, methode: &str, params: &Value, id: &Value) -> Result<bool, Response> {
    let lire = |n: &str| entetes.get(n).and_then(|v| v.to_str().ok());
    let entete = lire("mcp-protocol-version");
    let meta = params["_meta"]["io.modelcontextprotocol/protocolVersion"].as_str();
    let inconnue = |v: &str| {
        let toutes: Vec<&str> = std::iter::once(ACTUELLE).chain(ANCIENNES).collect();
        erreur(400, id, -32022, "Unsupported protocol version", Some(json!({ "supported": toutes, "requested": v })))
    };
    let decale = |quoi: String| erreur(400, id, -32020, format!("Header mismatch: {quoi}"), None);
    match (entete, meta) {
        (e, Some(m)) => {
            if e != Some(m) {
                return Err(decale(format!("MCP-Protocol-Version is {} but _meta says '{m}'", e.unwrap_or("missing"))));
            }
            if m != ACTUELLE {
                return Err(inconnue(m));
            }
            if lire("mcp-method") != Some(methode) {
                return Err(decale(format!("Mcp-Method must be '{methode}'")));
            }
            if methode == "tools/call" && lire("mcp-name").map(decoder).as_deref() != params["name"].as_str() {
                return Err(decale("Mcp-Name does not match params.name".to_owned()));
            }
            Ok(true)
        }
        (Some(e), None) if e == ACTUELLE => Err(decale("_meta must carry io.modelcontextprotocol/protocolVersion".to_owned())),
        (Some(e), None) if !ANCIENNES.contains(&e) => Err(inconnue(e)),
        _ => Ok(false),
    }
}

pub async fn recevoir(request: Request) -> laravel::Result<Response> {
    if !origine_bonne(&request) {
        return Ok(erreur(403, &Value::Null, -32000, "Origin not allowed", None));
    }
    // Le jeton d'abord : sans lui, on ne dit rien, même pas si la demande est bien écrite.
    let jeton = match request.bearer_token() {
        Some(t) => jetons::reconnaitre(t).await?,
        None => None,
    };
    let Some(jeton) = jeton else {
        return Ok(erreur(401, &Value::Null, -32001, "Il faut un jeton valable : Authorization: Bearer arbre_…", None).with_header("www-authenticate", "Bearer realm=\"arbre\""));
    };
    if request.method() != Method::POST {
        return Ok("".with_status(StatusCode::METHOD_NOT_ALLOWED).with_header("allow", "POST").into_response());
    }
    let message: Value = match request.json() {
        Ok(m) => m,
        Err(_) => return Ok(erreur(400, &Value::Null, -32700, "Parse error", None)),
    };
    let (id, params) = (&message["id"], &message["params"]);
    let Some(methode) = message["method"].as_str().filter(|_| message["jsonrpc"] == "2.0") else {
        return Ok(erreur(400, id, -32600, "Invalid Request", None));
    };
    if id.is_null() {
        // Une notification : il n'y a rien à répondre.
        return Ok("".with_status(StatusCode::ACCEPTED).into_response());
    }
    let sans_session = match version(request.headers(), methode, params, id) {
        Ok(v) => v,
        Err(r) => return Ok(r),
    };
    let moi = json!({ "name": "arbre-familial", "title": "Arbre familial", "version": env!("CARGO_PKG_VERSION") });
    let mut resultat = match methode {
        "server/discover" if sans_session => {
            let toutes: Vec<&str> = std::iter::once(ACTUELLE).chain(ANCIENNES).collect();
            json!({ "supportedVersions": toutes, "capabilities": { "tools": {} }, "instructions": CONSIGNES, "ttlMs": 3_600_000, "cacheScope": "private" })
        }
        "initialize" if !sans_session => {
            let demandee = params["protocolVersion"].as_str().unwrap_or("");
            let choisie = ANCIENNES.into_iter().find(|v| *v == demandee).unwrap_or(ANCIENNES[0]);
            json!({ "protocolVersion": choisie, "capabilities": { "tools": {} }, "serverInfo": moi, "instructions": CONSIGNES })
        }
        "ping" if !sans_session => json!({}),
        "tools/list" if sans_session => json!({ "tools": outils(), "ttlMs": 3_600_000, "cacheScope": "private" }),
        "tools/list" => json!({ "tools": outils() }),
        "tools/call" => {
            let arguments = &params["arguments"];
            let Some(code) = arguments["code"].as_str().filter(|c| !c.trim().is_empty()) else {
                return Ok(erreur(if sans_session { 400 } else { 200 }, id, -32602, "Il manque `code`.", None));
            };
            match params["name"].as_str() {
                Some("search") => chercher(code).await?,
                Some("execute") => executer(&jeton, code, arguments["essai"] == true).await?,
                _ => return Ok(erreur(if sans_session { 400 } else { 200 }, id, -32602, "Unknown tool", None)),
            }
        }
        _ => return Ok(erreur(if sans_session { 404 } else { 200 }, id, -32601, "Method not found", None)),
    };
    if sans_session {
        resultat["resultType"] = json!("complete");
        resultat["_meta"] = json!({ "io.modelcontextprotocol/serverInfo": moi });
    }
    Ok(Json(json!({ "jsonrpc": "2.0", "id": id, "result": resultat })).with_header("cache-control", "no-store").into_response())
}

fn raccourcir(texte: String) -> String {
    if texte.len() <= LONGUEUR {
        return texte;
    }
    let mut fin = LONGUEUR;
    while !texte.is_char_boundary(fin) {
        fin -= 1;
    }
    format!("{}\n--- TRUNCATED --- La réponse est trop longue : rends seulement ce dont tu as besoin, ou utilise `limite` et `page`.", &texte[..fin])
}

fn presenter(r: Resultat, note: Option<String>) -> Value {
    let rate = r.erreur.is_some();
    let mut texte = match (r.erreur, r.valeur) {
        (Some(e), _) => format!("Erreur : {}", e.trim_start_matches("Error: ").trim_end()),
        (None, Some(v)) => v,
        (None, None) => "Fait. Le code n’a rien rendu.".to_owned(),
    };
    if !r.journal.is_empty() {
        texte += &format!("\n\nconsole :\n{}", r.journal.join("\n"));
    }
    texte = raccourcir(texte);
    if let Some(n) = note {
        texte += &format!("\n\n{n}");
    }
    json!({ "content": [{ "type": "text", "text": texte }], "isError": rate })
}

async fn chercher(code: &str) -> laravel::Result<Value> {
    let _place = PLACES.acquire().await.map_err(laravel::Error::from)?;
    let code = code.to_owned();
    let r = tokio::task::spawn_blocking(move || bac::lancer(&code, SPEC, None)).await.map_err(laravel::Error::from)?;
    Ok(presenter(r, None))
}

/// Dit à la transaction de tout défaire, sans que ce soit une panne.
#[derive(Debug, thiserror::Error)]
#[error("tout est défait")]
struct Defaire;

async fn executer(jeton: &Jeton, code: &str, essai: bool) -> laravel::Result<Value> {
    let _place = PLACES.acquire().await.map_err(laravel::Error::from)?;
    let qui = Visiteur { id: format!("jeton-{}", jeton.id), nom: Some(format!("{} (IA)", jeton.nom)), ..Visiteur::default() };
    let mut api = Api::new(qui, jeton.ecrire);
    let code = code.to_owned();
    let (envoyer, mut recevoir) = mpsc::unbounded_channel();
    let fil = tokio::task::spawn_blocking(move || bac::lancer(&code, SPEC, Some(envoyer)));
    let mut fini: Option<Resultat> = None;
    let sortie = db::transaction(async |_| {
        while let Some(d) = recevoir.recv().await {
            // Chaque demande a son propre point de retour : une erreur attrapée par le code n'abîme pas la suite.
            let mut refus = None;
            let r = db::transaction(async |_| match api.repondre(&d.options).await {
                Ok(v) => Ok(v),
                Err(e) => {
                    refus = Some(e);
                    Err(laravel::Error::from(Defaire))
                }
            })
            .await;
            let reponse = match (r, refus) {
                (Ok(v), _) => Ok(v),
                (_, Some(e)) => Err(e),
                (Err(e), None) => return Err(e),
            };
            let _ = d.reponse.send(reponse);
        }
        let r = fil.await.map_err(laravel::Error::from)?;
        let rate = r.erreur.is_some();
        fini = Some(r);
        if rate || essai { Err(laravel::Error::from(Defaire)) } else { Ok(()) }
    })
    .await;
    let n = api.changements;
    let s = if n > 1 { "s" } else { "" };
    match (sortie, fini) {
        (Ok(()), Some(r)) => Ok(presenter(r, (n > 0).then(|| format!("{n} changement{s} gardé{s}. L’administrateur les voit dans l’historique et peut les annuler.")))),
        (Err(_), Some(r)) if r.erreur.is_some() => Ok(presenter(r, (n > 0).then(|| format!("Rien n’a été gardé : {n} changement{s} défait{s}.")))),
        (Err(_), Some(r)) if essai => Ok(presenter(r, Some(format!("Essai : {n} changement{s} testé{s}, rien n’a été gardé.")))),
        (Err(e), _) => Err(e),
        (Ok(()), None) => Err(laravel::Error::msg("le code n’a pas fini")),
    }
}
