//! Ce que `codemode.request` peut faire. Les mêmes règles que pour la famille, sans aucune suppression,
//! et sans les détails des personnes en vie.

use std::pin::Pin;

use laravel::validation::{InvalidInput, Validate, ValidationError};
use laravel::db;
use laravel::prelude::route;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use super::bac::Refus;
use crate::acces::{Visiteur, sans_accents};
use crate::http::handlers::{depots, documents, liens, personnes};
use crate::jetons::Jeton;
use crate::lecture;

pub struct Api {
    qui: Visiteur,
    jeton: i64,
    ecrire: bool,
    /// L'arbre déjà lu, tant que rien n'a changé.
    arbre: Option<Value>,
    pub changements: usize,
}

type Reponse = Result<Value, Refus>;

fn non(statut: u16, message: impl Into<String>) -> Refus {
    Refus { statut, message: message.into() }
}

/// Une phrase que l'IA peut comprendre, sans rien dire du serveur.
fn traduire(e: &laravel::Error) -> Refus {
    if let Some(i) = e.downcast_ref::<InvalidInput>() {
        let phrases: Vec<String> = i.errors().iter().flat_map(|(champ, m)| m.iter().map(move |m| format!("{champ} : {m}"))).collect();
        return non(422, phrases.join(" "));
    }
    let texte = e.to_string();
    if texte.contains("404") || texte.to_lowercase().contains("not found") {
        return non(404, "Introuvable : vérifie les numéros.");
    }
    tracing::error!(erreur = %e, "demande MCP refusée");
    non(500, "L’arbre n’a pas pu faire ça.")
}

async fn lire<T: DeserializeOwned + Validate + Send + Sync>(corps: Value) -> Result<T, Refus> {
    let forme: T = serde_json::from_value(corps).map_err(|e| non(422, format!("Le corps ne va pas : {e}")))?;
    match forme.validate().await {
        Ok(()) => Ok(forme),
        Err(ValidationError::Invalid(i)) => Err(traduire(&i.into())),
        Err(ValidationError::Failed(e)) => Err(traduire(&e)),
    }
}

fn simple(texte: &str) -> String {
    sans_accents(&texte.to_lowercase())
}

fn mots<'a>(v: &'a Value, cle: &str) -> &'a str {
    v[cle].as_str().unwrap_or("")
}

fn nom(p: &Value) -> String {
    [mots(p, "usuel"), mots(p, "nom")].join(" ").trim().to_owned()
}

/// Les champs qu'on accepte, pour dire clairement quand l'un d'eux n'existe pas.
fn connus(corps: &Map<String, Value>, permis: &[&str]) -> Result<(), Refus> {
    let inconnus: Vec<&str> = corps.keys().map(String::as_str).filter(|c| !permis.contains(c)).collect();
    if inconnus.is_empty() { Ok(()) } else { Err(non(422, format!("Champ inconnu : {}. Champs possibles : {}.", inconnus.join(", "), permis.join(", ")))) }
}

const FICHE: [&str; 14] =
    ["prenoms", "usuel", "nom", "nom_usage", "autre_nom", "sexe", "branche", "vie", "naissance", "naissance_lieu", "mort", "mort_lieu", "metier", "notes"];
const LIEN: [&str; 7] = ["genre", "personne", "avec", "autre_parent", "doute", "adoption", "marie"];

impl Api {
    pub fn new(jeton: &Jeton) -> Self {
        Self { qui: jeton.visiteur(), jeton: jeton.id, ecrire: jeton.ecrire, arbre: None, changements: 0 }
    }

    /// Répond à une demande. Une écriture refusée ne laisse rien derrière elle.
    pub fn repondre<'a>(&'a mut self, options: &'a Value) -> Pin<Box<dyn Future<Output = Reponse> + Send + 'a>> {
        Box::pin(self.aiguiller(options))
    }

    async fn aiguiller(&mut self, options: &Value) -> Reponse {
        let methode = options["method"].as_str().unwrap_or("GET").to_uppercase();
        let brut = options["path"].as_str().ok_or_else(|| non(400, "Il manque `path`, par exemple « /personnes »."))?;
        let chemin = brut.split('?').next().unwrap_or("").trim_matches('/');
        if brut.contains('?') {
            return Err(non(400, "Mets les paramètres dans `query`, pas dans `path`."));
        }
        let bouts: Vec<&str> = chemin.split('/').collect();
        let numero = |t: &str| t.parse::<i64>().map_err(|_| non(400, format!("« {t} » n’est pas un numéro.")));
        let lecture = methode == "GET";
        if !lecture && !self.ecrire {
            return Err(non(403, "Ce jeton peut seulement lire."));
        }
        let corps = match &options["body"] {
            Value::Null => Map::new(),
            Value::Object(o) => o.clone(),
            Value::String(t) => serde_json::from_str(t).map_err(|_| non(400, "Le corps n’est pas du JSON."))?,
            _ => return Err(non(400, "Le corps doit être un objet.")),
        };
        // Demander un lien d'envoi ne change pas encore l'arbre.
        if let ("POST", ["sources", id, "images"]) = (methode.as_str(), bouts.as_slice()) {
            return self.deposer(numero(id)?).await;
        }
        let reponse = match (methode.as_str(), bouts.as_slice()) {
            ("GET", ["personnes"]) => self.chercher(&options["query"]).await,
            ("GET", ["personnes", id]) => self.fiche(numero(id)?).await,
            ("GET", ["branches"]) => self.branches().await,
            ("POST", ["personnes"]) => self.ajouter(corps).await,
            ("PATCH", ["personnes", id]) => self.completer(numero(id)?, corps).await,
            ("POST", ["liens"]) => self.relier(corps).await,
            ("PATCH", ["unions", id]) => self.preciser(numero(id)?, corps).await,
            ("POST", ["sources"]) => self.prouver(corps).await,
            ("DELETE", _) => Err(non(405, "Rien ne se supprime par ici. L’administrateur le fait sur le site.")),
            _ => Err(non(404, format!("{methode} /{chemin} n’existe pas. Regarde codemode.spec().paths."))),
        };
        if !lecture && reponse.is_ok() {
            self.arbre = None;
            self.changements += 1;
        }
        reponse
    }

    async fn arbre(&mut self) -> Result<&Value, Refus> {
        if self.arbre.is_none() {
            self.arbre = Some(lecture::arbre(false).await.map_err(|e| traduire(&e))?);
        }
        Ok(self.arbre.as_ref().unwrap_or(&Value::Null))
    }

    async fn chercher(&mut self, query: &Value) -> Reponse {
        let arbre = self.arbre().await?;
        let vide = Vec::new();
        let liste = arbre["personnes"].as_array().unwrap_or(&vide);
        let cherche: Vec<String> = simple(mots(query, "q")).split_whitespace().map(str::to_owned).collect();
        let branche = match &query["branche"] {
            Value::Null => None,
            b => Some(trouver_branche(arbre, b)?),
        };
        let annees = query["ne_entre"].as_array().map(|a| (a.first().and_then(Value::as_i64).unwrap_or(0), a.get(1).and_then(Value::as_i64).unwrap_or(9999)));
        let sans = mots(query, "sans");
        let avec_parents: std::collections::HashSet<i64> = arbre["filiations"].as_array().unwrap_or(&vide).iter().filter_map(|f| f["enfant"].as_i64()).collect();
        let trouves: Vec<&Value> = liste
            .iter()
            .filter(|p| {
                let texte = simple(&format!(
                    "{} {} {} {} {} {} {} {}",
                    mots(p, "prenoms"), mots(p, "usuel"), mots(p, "nom"), mots(p, "nomUsage"), mots(p, "autreNom"), mots(p, "metier"), mots(&p["naissance"], "lieu"), mots(&p["mort"], "lieu")
                ));
                cherche.iter().all(|m| texte.contains(m.as_str()))
                    && branche.is_none_or(|b| p["branche"].as_i64() == Some(b))
                    && annees.is_none_or(|(a, b)| p["naissance"]["annee"].as_i64().is_some_and(|n| n >= a && n <= b))
                    && match sans {
                        "parents" => !p["id"].as_i64().is_some_and(|i| avec_parents.contains(&i)),
                        "naissance" | "mort" => p[sans].is_null() && !(sans == "mort" && mots(p, "vie") == "vivant") && p["masque"].is_null(),
                        "metier" => p["metier"].is_null() && p["masque"].is_null(),
                        _ => true,
                    }
            })
            .collect();
        let limite = query["limite"].as_u64().unwrap_or(50).clamp(1, 1000) as usize;
        let page = query["page"].as_u64().unwrap_or(1).max(1) as usize;
        let personnes: Vec<Value> = trouves.iter().skip((page - 1) * limite).take(limite).map(|p| resume(arbre, p)).collect();
        Ok(json!({ "total": trouves.len(), "personnes": personnes }))
    }

    async fn fiche(&mut self, id: i64) -> Reponse {
        let plus = lecture::fiche(id, false, "").await.map_err(|e| traduire(&e))?.ok_or_else(|| non(404, format!("Personne n’a le numéro {id}.")))?;
        let arbre = self.arbre().await?;
        let vide = Vec::new();
        let liste = |cle: &str| arbre[cle].as_array().unwrap_or(&vide);
        let qui = |n: &Value| liste("personnes").iter().find(|p| p["id"] == *n).map_or(Value::Null, |p| json!({ "id": p["id"], "nom": nom(p) }));
        let p = liste("personnes").iter().find(|p| p["id"].as_i64() == Some(id)).ok_or_else(|| non(404, "Introuvable."))?;
        let doute = |f: &Value, mut v: Value| {
            if f["doute"] == true {
                v["doute"] = json!(true);
            }
            if f["adoption"] == true {
                v["adoption"] = json!(true);
            }
            v
        };
        let moi = json!(id);
        let parents: Vec<Value> = liste("filiations").iter().filter(|f| f["enfant"] == moi).map(|f| doute(f, qui(&f["parent"]))).collect();
        let enfants: Vec<Value> = liste("filiations").iter().filter(|f| f["parent"] == moi).map(|f| doute(f, qui(&f["enfant"]))).collect();
        let conjoints: Vec<Value> = liste("unions")
            .iter()
            .filter(|u| u["a"] == moi || u["b"] == moi)
            .map(|u| {
                let mut v = qui(if u["a"] == moi { &u["b"] } else { &u["a"] });
                for (vers, de) in [("union", "id"), ("type", "type"), ("date", "texte"), ("lieu", "lieu"), ("fin", "fin")] {
                    if !u[de].is_null() {
                        v[vers] = u[de].clone();
                    }
                }
                v
            })
            .collect();
        let mes_parents: Vec<&Value> = parents.iter().map(|x| &x["id"]).collect();
        let mut freres: Vec<&Value> = liste("filiations").iter().filter(|f| f["enfant"] != moi && mes_parents.contains(&&f["parent"])).map(|f| &f["enfant"]).collect();
        freres.extend(liste("fratries").iter().filter(|f| f["a"] == moi || f["b"] == moi).map(|f| if f["a"] == moi { &f["b"] } else { &f["a"] }));
        freres.sort_by_key(|v| v.as_i64());
        freres.dedup();
        let documents: Vec<Value> = plus["documents"]
            .as_array()
            .unwrap_or(&vide)
            .iter()
            .map(|d| json!({ "id": d["id"], "titre": d["titre"], "date": d["sousTitre"], "type": d["type"], "source": d["source"], "url": d["url"], "description": d["description"], "images": d["fichiers"].as_array().map_or(0, Vec::len) }))
            .collect();
        let mut v = resume(arbre, p);
        for (vers, de) in [("prenoms", "prenoms"), ("usuel", "usuel"), ("nom_de_naissance", "nom"), ("nom_usage", "nomUsage"), ("autre_nom", "autreNom"), ("metier", "metier")] {
            if !p[de].is_null() {
                v[vers] = p[de].clone();
            }
        }
        for quoi in ["naissance", "mort"] {
            if !p[quoi]["lieu"].is_null() {
                v[format!("{quoi}_lieu")] = p[quoi]["lieu"].clone();
            }
        }
        if p["masque"] == true {
            v["en_vie"] = json!("Ses détails sont cachés.");
        }
        v["notes"] = plus["notes"].clone();
        v["parents"] = json!(parents);
        v["conjoints"] = json!(conjoints);
        v["enfants"] = json!(enfants);
        v["freres_et_soeurs"] = freres.into_iter().map(qui).collect();
        v["documents"] = json!(documents);
        Ok(v)
    }

    async fn branches(&mut self) -> Reponse {
        let arbre = self.arbre().await?;
        let vide = Vec::new();
        let gens = arbre["personnes"].as_array().unwrap_or(&vide);
        Ok(arbre["branches"]
            .as_array()
            .unwrap_or(&vide)
            .iter()
            .map(|b| json!({ "id": b["id"], "nom": b["nom"], "description": b["description"], "personnes": gens.iter().filter(|p| p["branche"] == b["id"]).count() }))
            .collect())
    }

    async fn ajouter(&mut self, mut corps: Map<String, Value>) -> Reponse {
        let force = corps.remove("meme_si_doublon").is_some_and(|v| v == true);
        let mut permis = FICHE.to_vec();
        permis.push("lien");
        connus(&corps, &permis)?;
        if let Some(Value::Object(l)) = corps.get("lien") {
            connus(l, &LIEN)?;
        }
        let arbre = self.arbre().await?;
        if let Some(b) = corps.get("branche").filter(|b| !b.is_null()) {
            let id = trouver_branche(arbre, b)?;
            corps.insert("branche".into(), json!(id));
        }
        corps.entry("vie").or_insert(json!("inconnu"));
        if !force {
            sans_doublon(arbre, &corps)?;
        }
        let forme: personnes::Personne = lire(Value::Object(corps)).await?;
        let (id, nom) = personnes::creer(&self.qui, forme).await.map_err(|e| traduire(&e))?;
        Ok(json!({ "id": id, "nom": nom }))
    }

    async fn completer(&mut self, id: i64, mut corps: Map<String, Value>) -> Reponse {
        connus(&corps, &FICHE)?;
        if corps.is_empty() {
            return Err(non(422, "Rien à changer."));
        }
        if let Some(b) = corps.get("branche").filter(|b| !b.is_null()) {
            let b = trouver_branche(self.arbre().await?, b)?;
            corps.insert("branche".into(), json!(b));
        }
        #[derive(db::FromRow)]
        struct Avant {
            #[db(json)]
            v: Value,
            cachee: bool,
        }
        let avant: Option<Avant> = db::query!(
            "SELECT jsonb_build_object('prenoms', prenoms, 'usuel', usuel, 'nom', nom, 'nom_usage', nom_usage, 'autre_nom', autre_nom, 'distinction', distinction, 'sexe', sexe,
                'branche', branche_id, 'vie', vie, 'naissance', naissance_texte, 'naissance_lieu', naissance_lieu, 'mort', mort_texte, 'mort_lieu', mort_lieu,
                'metier', metier, 'notes', notes, 'details_visibles', details_visibles) AS v,
                NOT details_visibles AND (vie = 'vivant' OR (vie = 'inconnu' AND coalesce(naissance_annee, 0) > extract(year FROM now()) - 100)) AS cachee
             FROM personnes WHERE id = {id} AND supprimee_le IS NULL"
        )
        .select_one_as()
        .await
        .map_err(|e| traduire(&e.into()))?;
        let avant = avant.ok_or_else(|| non(404, format!("Personne n’a le numéro {id}.")))?;
        let mut fiche = avant.v;
        // Une IA ne voit pas les détails d'une personne en vie : elle peut en ajouter, pas écraser ceux qui existent.
        if avant.cachee {
            for champ in ["naissance", "naissance_lieu", "metier", "notes"] {
                if corps.contains_key(champ) && fiche[champ].as_str().is_some_and(|t| !t.is_empty()) {
                    return Err(non(409, format!("« {champ} » est déjà rempli, mais caché parce que cette personne est en vie. C’est à la famille de le changer sur le site.")));
                }
            }
        }
        // Si le prénom change, le prénom usuel d'avant n'a de sens que s'il est encore dedans.
        if let Some(p) = corps.get("prenoms").and_then(Value::as_str)
            && !corps.contains_key("usuel")
            && !p.split_whitespace().any(|m| m == mots(&fiche, "usuel"))
        {
            fiche["usuel"] = Value::Null;
        }
        for (champ, valeur) in corps {
            fiche[champ] = valeur;
        }
        if fiche["vie"].is_null() {
            fiche["vie"] = json!("inconnu");
        }
        let forme: personnes::Personne = lire(fiche).await?;
        personnes::changer(&self.qui, id, forme).await.map_err(|e| traduire(&e))?;
        let nom = crate::operations::nom_de(id).await.map_err(|e| traduire(&e))?;
        Ok(json!({ "id": id, "nom": nom }))
    }

    async fn relier(&mut self, corps: Map<String, Value>) -> Reponse {
        connus(&corps, &LIEN)?;
        let forme: liens::Lien = lire(Value::Object(corps)).await?;
        liens::lier(&self.qui, &forme).await.map_err(|e| traduire(&e))?;
        Ok(json!({ "ok": true }))
    }

    async fn preciser(&mut self, id: i64, corps: Map<String, Value>) -> Reponse {
        connus(&corps, &["type", "date", "lieu", "fin", "fin_type"])?;
        let forme: liens::Couple = lire(Value::Object(corps)).await?;
        liens::changer_union(&self.qui, id, forme).await.map_err(|e| traduire(&e))?;
        Ok(json!({ "ok": true }))
    }

    async fn prouver(&mut self, corps: Map<String, Value>) -> Reponse {
        connus(&corps, &["titre", "type", "source", "url", "description", "personnes"])?;
        if ["source", "url", "description"].iter().all(|c| corps.get(*c).and_then(Value::as_str).unwrap_or("").trim().is_empty()) {
            return Err(non(422, "Dis où se trouve la preuve : « source », « url » ou « description »."));
        }
        let forme: documents::Document = lire(Value::Object(corps)).await?;
        let id = documents::creer(&self.qui, forme).await.map_err(|e| traduire(&e))?;
        Ok(json!({ "id": id }))
    }

    async fn deposer(&mut self, id: i64) -> Reponse {
        let cle = depots::ouvrir(self.jeton, id).await.map_err(|e| traduire(&e))?;
        let adresse = route!(depots::recevoir, cle).map_err(|e| traduire(&e))?.to_string();
        let commande = format!("curl -F 'fichiers[]=@page1.jpg' -F 'fichiers[]=@page2.jpg' '{adresse}'");
        Ok(json!({ "adresse": adresse, "minutes": 15, "commande": commande, "regles": "Une seule fois. JPG, PNG, WebP, GIF ou PDF, 12 fichiers au plus, 25 Mo chacun, dans l’ordre des pages." }))
    }
}

fn resume(arbre: &Value, p: &Value) -> Value {
    let branche = arbre["branches"].as_array().and_then(|l| l.iter().find(|b| b["id"] == p["branche"])).map_or(Value::Null, |b| b["nom"].clone());
    let mut v = json!({ "id": p["id"], "nom": nom(p), "vie": p["vie"], "branche": branche });
    for (vers, valeur) in [("naissance", &p["naissance"]["texte"]), ("mort", &p["mort"]["texte"]), ("sexe", &p["sexe"])] {
        if !valeur.is_null() {
            v[vers] = valeur.clone();
        }
    }
    v
}

fn trouver_branche(arbre: &Value, demande: &Value) -> Result<i64, Refus> {
    let vide = Vec::new();
    let liste = arbre["branches"].as_array().unwrap_or(&vide);
    let texte = demande.as_str().map(simple).unwrap_or_default();
    let trouvee = liste.iter().find(|b| b["id"] == *demande || (!texte.is_empty() && (simple(mots(b, "nom")) == texte || simple(mots(b, "cle")) == texte)));
    trouvee.and_then(|b| b["id"].as_i64()).ok_or_else(|| {
        let noms: Vec<&str> = liste.iter().map(|b| mots(b, "nom")).collect();
        non(422, format!("Cette branche n’existe pas. Branches : {}.", noms.join(", ")))
    })
}

/// Même prénom, même nom, et une année de naissance qui ne dit pas le contraire : c'est sans doute la même personne.
fn sans_doublon(arbre: &Value, corps: &Map<String, Value>) -> Result<(), Refus> {
    let lire = |c: &str| corps.get(c).and_then(Value::as_str).unwrap_or("");
    let prenom = |usuel: &str, prenoms: &str| simple(if usuel.is_empty() { prenoms.split_whitespace().next().unwrap_or("") } else { usuel });
    let (moi, mon_nom) = (prenom(lire("usuel"), lire("prenoms")), simple(lire("nom")));
    let annee = crate::dates::lire(lire("naissance")).ok().flatten().and_then(|q| q.annee).map(i64::from);
    let vide = Vec::new();
    let pareils: Vec<String> = arbre["personnes"]
        .as_array()
        .unwrap_or(&vide)
        .iter()
        .filter(|p| prenom(mots(p, "usuel"), mots(p, "prenoms")) == moi && simple(mots(p, "nom")) == mon_nom)
        .filter(|p| match (annee, p["naissance"]["annee"].as_i64()) {
            (Some(a), Some(b)) => (a - b).abs() <= 1,
            _ => true,
        })
        .map(|p| format!("{} (numéro {}{})", nom(p), p["id"], p["naissance"]["texte"].as_str().map(|t| format!(", {t}")).unwrap_or_default()))
        .collect();
    if pareils.is_empty() {
        return Ok(());
    }
    Err(non(409, format!("Déjà dans l’arbre ? {}. Complète cette fiche, ou ajoute `meme_si_doublon: true` si c’est vraiment quelqu’un d’autre.", pareils.join(" ; "))))
}
