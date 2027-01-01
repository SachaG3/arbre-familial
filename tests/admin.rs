//! Le compte de l'administrateur, le retour en arrière, et la porte des IA.

use app::acces::{self, Porte};
use app::jetons;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

const FAMILLE: &str = "marbre jeudi cerise patience soupape";
const ADMIN: &str = "voyelle tricoter hachoir nitrate dresser fleur";
const MAIL: &str = "chef@exemple.fr";

async fn preparer() {
    acces::definir(Porte::Famille, FAMILLE).await.unwrap();
    acces::definir(Porte::Admin, ADMIN).await.unwrap();
}

async fn dedans(qui: &str, admin: bool) -> Value {
    json!({ "visiteur": {
        "id": qui, "nom": qui, "moi": null, "version": acces::version().await.unwrap(),
        "admin_jusque": if admin { acces::maintenant() + 600 } else { 0 },
    }})
}

async fn compter(sql: &'static str) -> i64 {
    db::default_connection().unwrap().query(sql).scalar::<i64>().await.unwrap().unwrap_or(0)
}

async fn executer(sql: &'static str) {
    db::default_connection().unwrap().query(sql).update().await.unwrap();
}

async fn ajouter(app: &Application, qui: &str, prenom: &str) -> i64 {
    app.post("/personnes").with_session(dedans(qui, false).await).json(json!({ "prenoms": prenom, "nom": "Essai", "vie": "mort" })).await.assert_redirect();
    compter("SELECT max(id) FROM personnes").await
}

// ------------------------------------------------------------------ le compte

#[laravel::test]
async fn l_admin_entre_avec_son_adresse_et_son_mot_de_passe(app: Application) {
    preparer().await;
    let essai = |mail: &'static str, mot: &'static str| app.post("/entree/admin").form([("mail", mail), ("mot_de_passe", mot)]);
    // Un mauvais mot de passe ne réserve pas l'adresse.
    essai("pirate@exemple.fr", "faux").await.assert_session_missing("visiteur");
    assert_eq!(acces::mail_admin().await.unwrap(), None);
    // La première fois, l'adresse écrite avec le bon mot de passe devient celle du compte.
    essai(" Chef@Exemple.fr ", ADMIN).await.assert_redirect_to("/bienvenue").assert_session_present("visiteur");
    assert_eq!(acces::mail_admin().await.unwrap().as_deref(), Some(MAIL));
    essai("autre@exemple.fr", ADMIN).await.assert_session_missing("visiteur");
    essai(MAIL, FAMILLE).await.assert_session_missing("visiteur");
    essai(MAIL, ADMIN).await.assert_redirect_to("/bienvenue");
}

#[laravel::test]
async fn le_mot_de_passe_admin_seul_n_ouvre_plus_rien(app: Application) {
    preparer().await;
    app.post("/entree").form([("mot_de_passe", ADMIN)]).await.assert_session_missing("visiteur");
    let annie = dedans("Annie", false).await;
    app.post("/admin").with_session(annie.clone()).json(json!({ "mot_de_passe": ADMIN })).await.assert_status(422);
    app.post("/admin").with_session(annie.clone()).json(json!({ "mail": MAIL, "mot_de_passe": "faux" })).await.assert_status(422);
    app.post("/admin").with_session(annie).json(json!({ "mail": MAIL, "mot_de_passe": ADMIN })).await.assert_redirect();
}

#[laravel::test]
async fn changer_l_adresse_demande_le_mot_de_passe(app: Application) {
    preparer().await;
    acces::regler("mail_admin", MAIL).await.unwrap();
    let chef = dedans("Chef", true).await;
    app.put("/reglages/mail").with_session(chef.clone()).json(json!({ "mail": "neuf@exemple.fr", "mot_de_passe": "faux" })).await.assert_status(422);
    app.put("/reglages/mail").with_session(dedans("Annie", false).await).json(json!({ "mail": "neuf@exemple.fr", "mot_de_passe": ADMIN })).await.assert_status(403);
    app.put("/reglages/mail").with_session(chef).json(json!({ "mail": "Neuf@exemple.fr", "mot_de_passe": ADMIN })).await.assert_redirect();
    assert_eq!(acces::mail_admin().await.unwrap().as_deref(), Some("neuf@exemple.fr"));
}

#[laravel::test]
async fn les_reglages_ne_disent_rien_aux_autres(app: Application) {
    preparer().await;
    acces::regler("mail_admin", MAIL).await.unwrap();
    jetons::creer("Claude", true, None).await.unwrap();
    let page = app.get("/reglages").with_session(dedans("Annie", false).await).await.assert_ok().text();
    assert!(!page.contains(MAIL) && !page.contains("arbre_"), "l'adresse ou un jeton est sorti");
    let page = app.get("/reglages").with_session(dedans("Chef", true).await).await.assert_ok().text();
    assert!(page.contains(MAIL) && page.contains("arbre_"));
}

// ------------------------------------------------------------------ revenir en arrière

#[laravel::test]
async fn annuler_toute_une_session(app: Application) {
    preparer().await;
    let a = ajouter(&app, "Annie", "Louis").await;
    let premier = compter("SELECT max(id) FROM operations").await;
    ajouter(&app, "Annie", "Louise").await;
    let b = ajouter(&app, "Marie", "Marc").await;
    app.put(&format!("/personnes/{a}")).with_session(dedans("Annie", false).await).json(json!({ "prenoms": "Louis", "nom": "Essai", "vie": "mort", "metier": "Gantier" })).await.assert_redirect();
    let dernier = compter("SELECT max(id) FROM operations").await;

    let url = format!("/seances/{premier}/annuler");
    app.post(&url).with_session(dedans("Annie", false).await).json(json!({ "dernier": dernier })).await.assert_status(403);
    app.post(&url).with_session(dedans("Chef", true).await).json(json!({ "dernier": dernier })).await.assert_redirect();
    // Tout ce qu'Annie a fait est parti, ce que Marie a fait est resté.
    assert_eq!(compter("SELECT count(*) FROM personnes").await, 1);
    assert_eq!(compter("SELECT max(id) FROM personnes").await, b);
    assert_eq!(compter("SELECT count(*) FROM operations WHERE annulee_le IS NOT NULL").await, 3);

    // Une seule ligne d'historique, et elle s'annule d'un coup.
    let retour = compter("SELECT max(id) FROM operations").await;
    app.post(&format!("/operations/{retour}/annuler")).with_session(dedans("Chef", true).await).json(json!({})).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes").await, 3);
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE metier = 'Gantier'").await, 1);
    assert_eq!(compter("SELECT count(*) FROM operations WHERE annulee_le IS NOT NULL AND genre <> 'annulation'").await, 0);
}

#[laravel::test]
async fn une_session_garde_ce_que_les_autres_ont_continue(app: Application) {
    preparer().await;
    let a = ajouter(&app, "Annie", "Louis").await;
    let premier = compter("SELECT max(id) FROM operations").await;
    ajouter(&app, "Annie", "Louise").await;
    let dernier = compter("SELECT max(id) FROM operations").await;
    // Marie ajoute un enfant à Louis : Louis ne peut plus disparaître sans casser ce que Marie a fait.
    app.post("/personnes").with_session(dedans("Marie", false).await).json(json!({ "prenoms": "Marc", "vie": "mort", "lien": { "genre": "enfant", "personne": a } })).await.assert_redirect();
    app.post(&format!("/seances/{premier}/annuler")).with_session(dedans("Chef", true).await).json(json!({ "dernier": dernier })).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE usuel = 'Louise'").await, 0);
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE usuel IN ('Louis', 'Marc')").await, 2);
    assert_eq!(compter("SELECT count(*) FROM filiations").await, 1);
}

#[laravel::test]
async fn remettre_l_arbre_comme_avant_un_changement(app: Application) {
    preparer().await;
    let a = ajouter(&app, "Annie", "Louis").await;
    app.put(&format!("/personnes/{a}")).with_session(dedans("Marie", false).await).json(json!({ "prenoms": "Louis", "vie": "mort", "metier": "Gantier" })).await.assert_redirect();
    let ici = compter("SELECT max(id) FROM operations").await;
    // Annulé puis remis : le retour en arrière doit quand même tomber juste.
    app.post(&format!("/operations/{ici}/annuler")).with_session(dedans("Marie", false).await).json(json!({})).await.assert_redirect();
    app.put(&format!("/personnes/{a}")).with_session(dedans("Annie", false).await).json(json!({ "prenoms": "Louis", "vie": "mort", "metier": "Plombier" })).await.assert_redirect();
    ajouter(&app, "Annie", "Louise").await;
    app.delete(&format!("/personnes/{a}")).with_session(dedans("Chef", true).await).json(json!({})).await.assert_redirect();

    app.post(&format!("/operations/{ici}/revenir")).with_session(dedans("Marie", false).await).json(json!({})).await.assert_status(403);
    app.post(&format!("/operations/{ici}/revenir")).with_session(dedans("Chef", true).await).json(json!({})).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE supprimee_le IS NULL AND usuel = 'Louis' AND metier IS NULL AND nom = 'Essai'").await, 1);
    assert_eq!(compter("SELECT count(*) FROM personnes").await, 1);
}

#[laravel::test]
async fn l_historique_se_range_par_session(app: Application) {
    preparer().await;
    ajouter(&app, "Annie", "Louis").await;
    ajouter(&app, "Marie", "Marc").await;
    ajouter(&app, "Annie", "Louise").await;
    // Annie revient trois heures plus tard : c'est une autre session.
    db::query!("UPDATE operations SET cree_le = cree_le - interval '3 hours'").update().await.unwrap();
    ajouter(&app, "Annie", "Jeanne").await;
    let v = app::lecture::seances(false, "Annie", None).await.unwrap();
    let vues: Vec<(String, i64, bool)> = v.as_array().unwrap().iter().map(|s| (s["auteur"].as_str().unwrap().to_owned(), s["total"].as_i64().unwrap(), s["aMoi"] == true)).collect();
    assert_eq!(vues, [("Annie".to_owned(), 1, true), ("Annie".to_owned(), 2, true), ("Marie".to_owned(), 1, false)]);
    assert_eq!(v[2]["operations"][0]["annulable"], false);
    app.get("/historique").with_session(dedans("Annie", false).await).await.assert_ok();
}

// ------------------------------------------------------------------ la porte des IA

struct Ia<'a> {
    app: &'a Application,
    jeton: String,
}

impl Ia<'_> {
    /// Un appel comme le font les clients d'aujourd'hui : sans session, avec la version dans chaque demande.
    async fn outil(&self, nom: &str, arguments: Value) -> (bool, String) {
        let r = self
            .app
            .post("/mcp")
            .header("authorization", format!("Bearer {}", self.jeton))
            .header("mcp-protocol-version", "2026-07-28")
            .header("mcp-method", "tools/call")
            .header("mcp-name", nom)
            .json(json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": { "name": nom, "arguments": arguments,
                "_meta": { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }))
            .await
            .assert_ok()
            .json();
        assert_eq!(r["result"]["resultType"], "complete");
        (r["result"]["isError"] == true, r["result"]["content"][0]["text"].as_str().unwrap().to_owned())
    }

    async fn code(&self, code: &str) -> (bool, String) {
        self.outil("execute", json!({ "code": code })).await
    }
}

async fn ia(app: &Application, ecrire: bool) -> Ia<'_> {
    Ia { app, jeton: jetons::creer("Claude", ecrire, Some(30)).await.unwrap() }
}

#[laravel::test]
async fn sans_jeton_valable_la_porte_des_ia_est_fermee(app: Application) {
    preparer().await;
    let demande = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
    app.post("/mcp").json(demande.clone()).await.assert_status(401);
    // Être entré sur le site, même en administrateur, ne suffit pas.
    app.post("/mcp").with_session(dedans("Chef", true).await).json(demande.clone()).await.assert_status(401);
    app.post("/mcp").header("authorization", "Bearer arbre_faux").json(demande.clone()).await.assert_status(401);
    app.get("/mcp").await.assert_status(401);

    let bon = jetons::creer("Claude", true, Some(30)).await.unwrap();
    let auth = format!("Bearer {bon}");
    app.post("/mcp").header("authorization", &auth).json(demande.clone()).await.assert_ok();
    app.get("/mcp").header("authorization", &auth).await.assert_status(405);
    app.post("/mcp").header("authorization", &auth).header("origin", "https://pirate.exemple").json(demande.clone()).await.assert_status(403);
    // Le jeton n'est pas gardé en clair.
    assert_eq!(db::query!("SELECT count(*) FROM jetons WHERE empreinte = {bon} OR debut = {bon}").scalar::<i64>().await.unwrap(), Some(0));

    db::query!("UPDATE jetons SET expire_le = now() - interval '1 second'").update().await.unwrap();
    app.post("/mcp").header("authorization", &auth).json(demande.clone()).await.assert_status(401);
    db::query!("UPDATE jetons SET expire_le = NULL").update().await.unwrap();
    app.post("/mcp").header("authorization", &auth).json(demande.clone()).await.assert_ok();
    let id = compter("SELECT max(id) FROM jetons").await;
    app.delete(&format!("/jetons/{id}")).with_session(dedans("Annie", false).await).json(json!({})).await.assert_status(403);
    app.delete(&format!("/jetons/{id}")).with_session(dedans("Chef", true).await).json(json!({})).await.assert_redirect();
    app.post("/mcp").header("authorization", &auth).json(demande).await.assert_status(401);
}

#[laravel::test]
async fn seul_l_admin_cree_un_jeton(app: Application) {
    preparer().await;
    let forme = json!({ "nom": "Claude", "ecrire": true, "jours": 90 });
    app.post("/jetons").with_session(dedans("Annie", false).await).json(forme.clone()).await.assert_status(403);
    app.post("/jetons").json(forme.clone()).await.assert_status(401);
    app.post("/jetons").with_session(dedans("Chef", true).await).json(forme).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM jetons WHERE expire_le BETWEEN now() + interval '89 days' AND now() + interval '91 days'").await, 1);
}

#[laravel::test]
async fn les_anciens_et_les_nouveaux_clients_se_branchent(app: Application) {
    preparer().await;
    let auth = format!("Bearer {}", jetons::creer("Claude", true, None).await.unwrap());
    let ancien = |methode: &str, params: Value| app.post("/mcp").header("authorization", &auth).json(json!({ "jsonrpc": "2.0", "id": 1, "method": methode, "params": params }));
    let r = ancien("initialize", json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "x", "version": "1" } })).await.assert_ok().json();
    assert_eq!(r["result"]["protocolVersion"], "2025-06-18");
    app.post("/mcp").header("authorization", &auth).json(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await.assert_status(202);
    let r = ancien("tools/list", json!({})).header("mcp-protocol-version", "2025-06-18").await.assert_ok().json();
    let noms: Vec<&str> = r["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(noms, ["search", "execute"]);
    assert!(r["result"]["resultType"].is_null());

    let meta = json!({ "_meta": { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } });
    let r = ancien("server/discover", meta.clone()).header("mcp-protocol-version", "2026-07-28").header("mcp-method", "server/discover").await.assert_ok().json();
    assert_eq!((r["result"]["resultType"].as_str(), r["result"]["supportedVersions"][0].as_str()), (Some("complete"), Some("2026-07-28")));
    // Un en-tête qui ne dit pas la même chose que la demande est refusé.
    let r = ancien("tools/list", meta.clone()).header("mcp-protocol-version", "2026-07-28").header("mcp-method", "tools/call").await.assert_status(400).json();
    assert_eq!(r["error"]["code"], -32020);
    let r = ancien("tools/list", json!({})).header("mcp-protocol-version", "1900-01-01").await.assert_status(400).json();
    assert_eq!(r["error"]["code"], -32022);
    let r = ancien("prompts/list", meta).header("mcp-protocol-version", "2026-07-28").header("mcp-method", "prompts/list").await.assert_status(404).json();
    assert_eq!(r["error"]["code"], -32601);
}

#[laravel::test]
async fn une_ia_ajoute_une_famille_et_l_admin_annule_tout(app: Application) {
    preparer().await;
    let ia = ia(&app, true).await;
    let (_, spec) = ia.outil("search", json!({ "code": "async () => Object.keys((await codemode.spec()).paths)" })).await;
    assert!(spec.contains("/personnes"));
    let (rate, texte) = ia
        .code(
            "async () => {
                const r = (method, path, body, query) => codemode.request({ method, path, body, query });
                const pere = await r('POST', '/personnes', { prenoms: 'Louis Jean', nom: 'Dupont', sexe: 'M', naissance: 'vers 1880' });
                const mere = await r('POST', '/personnes', { prenoms: 'Marie', nom: 'Durand', sexe: 'F', lien: { genre: 'conjoint', personne: pere.id, marie: true } });
                for (const p of ['Jeanne', 'Émile']) await r('POST', '/personnes', { prenoms: p, nom: 'Dupont', naissance: '3 mars 1905', lien: { genre: 'enfant', personne: pere.id, autre_parent: mere.id, doute: true } });
                await r('PATCH', `/personnes/${pere.id}`, { metier: 'Gantier' });
                await r('POST', '/sources', { titre: 'Recensement', source: 'Archives, vue 12', personnes: [pere.id, mere.id] });
                const f = await r('GET', `/personnes/${pere.id}`);
                await r('PATCH', `/unions/${f.conjoints[0].union}`, { type: 'mariage', date: '4 mai 1902', lieu: 'Limoges' });
                const { total } = await r('GET', '/personnes', undefined, { q: 'dupont emile' });
                return { nom: f.nom, metier: f.metier, enfants: f.enfants, total, docs: f.documents.length };
            }",
        )
        .await;
    assert!(!rate, "{texte}");
    assert!(texte.contains(r#""metier":"Gantier""#) && texte.contains(r#""total":1"#) && texte.contains(r#""doute":true"#) && texte.contains(r#""docs":1"#), "{texte}");
    assert!(texte.contains("7 changements gardés"), "{texte}");
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE naissance_date = '1905-03-03' AND ajoute_par = 'Claude (IA)'").await, 2);

    // Dans l'historique, c'est une seule session, marquée comme venant d'une IA. L'admin l'annule d'un coup.
    let v = app::lecture::seances(true, "Chef", None).await.unwrap();
    assert_eq!((v.as_array().unwrap().len(), v[0]["ia"].as_bool(), v[0]["vifs"].as_i64()), (1, Some(true), Some(7)));
    app.post(&format!("/seances/{}/annuler", v[0]["premier"])).with_session(dedans("Chef", true).await).json(json!({ "dernier": v[0]["dernier"] })).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes").await + compter("SELECT count(*) FROM unions").await + compter("SELECT count(*) FROM documents").await, 0);
}

#[laravel::test]
async fn si_le_code_echoue_rien_ne_reste(app: Application) {
    preparer().await;
    let ia = ia(&app, true).await;
    let (rate, texte) = ia.code("async () => { await codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'Louis' } }); throw new Error('zut'); }").await;
    assert!(rate && texte.contains("zut") && texte.contains("Rien n’a été gardé"), "{texte}");
    let (rate, texte) = ia.outil("execute", json!({ "essai": true, "code": "async () => codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'Louis' } })" })).await;
    assert!(!rate && texte.contains("rien n’a été gardé"), "{texte}");
    assert_eq!(compter("SELECT count(*) FROM personnes").await + compter("SELECT count(*) FROM operations").await, 0);
    // Une erreur attrapée par le code n'empêche pas la suite.
    let (rate, texte) = ia
        .code("async () => { try { await codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'A', naissance: 'jamais' } }); } catch (e) { console.log(e.status, e.message); } return codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'Louis' } }); }")
        .await;
    assert!(!rate && texte.contains("422 naissance"), "{texte}");
    assert_eq!(compter("SELECT count(*) FROM personnes").await, 1);
}

#[laravel::test]
async fn une_ia_ne_supprime_rien_et_ne_voit_pas_les_vivants(app: Application) {
    preparer().await;
    let id = db::query!("INSERT INTO personnes (prenoms, usuel, nom, vie, naissance_texte, naissance_annee, naissance_precision, metier, notes) VALUES ('Annie', 'Annie', 'Essai', 'vivant', '1960', 1960, 'exacte', 'Infirmière', 'Un secret') RETURNING id")
        .insert_returning_id()
        .await
        .unwrap()
        .unwrap();
    let ia1 = ia(&app, true).await;
    let (_, texte) = ia1.code(&format!("async () => [await codemode.request({{ path: '/personnes/{id}' }}), await codemode.request({{ path: '/personnes' }})]")).await;
    assert!(texte.contains("Annie Essai") && !texte.contains("1960") && !texte.contains("Infirmière") && !texte.contains("secret"), "{texte}");
    // Elle ne peut pas non plus écraser ce qu'elle ne voit pas, mais elle peut compléter le reste.
    let (rate, texte) = ia1.code(&format!("async () => codemode.request({{ method: 'PATCH', path: '/personnes/{id}', body: {{ metier: 'Autre' }} }})")).await;
    assert!(rate && texte.contains("caché") && !texte.contains("Infirmière"), "{texte}");
    let (rate, texte) = ia1.code(&format!("async () => codemode.request({{ method: 'PATCH', path: '/personnes/{id}', body: {{ nom_usage: 'Martin' }} }})")).await;
    assert!(!rate, "{texte}");
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE metier = 'Infirmière' AND notes = 'Un secret' AND naissance_annee = 1960 AND nom_usage = 'Martin'").await, 1);
    for chemin in [format!("/personnes/{id}"), "/reglages".to_owned(), "/operations/1".to_owned()] {
        let (rate, texte) = ia1.code(&format!("async () => codemode.request({{ method: 'DELETE', path: '{chemin}' }})")).await;
        assert!(rate && texte.contains("Rien ne se supprime"), "{texte}");
    }
    // Un doublon est signalé.
    let (rate, texte) = ia1.code("async () => codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'annie', nom: 'ESSAI' } })").await;
    assert!(rate && texte.contains("meme_si_doublon"), "{texte}");
    // Un jeton de lecture lit, et c'est tout.
    let lit = ia(&app, false).await;
    assert!(!lit.code("async () => codemode.request({ path: '/branches' })").await.0);
    let (rate, texte) = lit.code("async () => codemode.request({ method: 'POST', path: '/personnes', body: { prenoms: 'X' } })").await;
    assert!(rate && texte.contains("seulement lire"), "{texte}");
}

// ------------------------------------------------------------------ les images envoyées par une IA

/// Un document avec son lien d'envoi. Rend le numéro du document et la fin de l'adresse.
async fn lien_d_envoi(ia: &Ia<'_>) -> (i64, String) {
    let (rate, texte) = ia
        .code("async () => { const { id } = await codemode.request({ method: 'POST', path: '/sources', body: { titre: 'Fiche', source: 'Archives' } }); return { id, ...await codemode.request({ method: 'POST', path: `/sources/${id}/images` }) }; }")
        .await;
    assert!(!rate && texte.contains("1 changement gardé"), "{texte}");
    let v: Value = serde_json::from_str(texte.split("\n\n").next().unwrap()).unwrap();
    let adresse = v["adresse"].as_str().unwrap();
    assert!(v["commande"].as_str().unwrap().contains(adresse));
    (v["id"].as_i64().unwrap(), format!("/depot/{}", adresse.rsplit_once("/depot/").unwrap().1))
}

#[laravel::test]
async fn une_ia_envoie_les_images_d_un_document(app: Application) {
    preparer().await;
    let ia = ia(&app, true).await;
    let (id, lien) = lien_d_envoi(&ia).await;
    assert_eq!(compter("SELECT count(*) FROM depots WHERE length(empreinte) = 64 AND expire_le BETWEEN now() + interval '14 minutes' AND now() + interval '15 minutes'").await, 1);

    // Un envoi refusé ne laisse rien et ne brûle pas le lien.
    app.post(&lien).await.assert_status(422);
    app.post(&lien).attach("fichiers[]", Attachment::fake_image("1.png", 90, 90)).attach("fichiers[]", Attachment::fake("2.jpg", 200)).await.assert_status(422);
    assert_eq!(compter("SELECT count(*) FROM fichiers").await, 0);

    let r = app.post(&lien).attach("fichiers[]", Attachment::fake_image("1.png", 900, 700)).attach("fichiers[]", Attachment::fake_image("2.png", 90, 90)).await.assert_ok().json();
    assert_eq!((r["document"].as_i64(), r["images"].as_i64()), (Some(id), Some(2)));
    assert_eq!(compter("SELECT count(*) FROM fichiers WHERE document_id IS NOT NULL AND position IN (1, 2)").await, 2);
    app.post(&lien).attach("fichiers[]", Attachment::fake_image("3.png", 90, 90)).await.assert_status(404);

    // L'administrateur le voit dans l'historique et peut l'annuler.
    let op = compter("SELECT max(id) FROM operations WHERE resume = 'a ajouté 2 images au document « Fiche »' AND auteur = 'Claude (IA)'").await;
    app.post(&format!("/operations/{op}/annuler")).with_session(dedans("Chef", true).await).json(json!({})).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM fichiers").await, 0);
}

#[laravel::test]
async fn un_lien_d_envoi_perime_ou_coupe_ne_marche_plus(app: Application) {
    preparer().await;
    let image = || Attachment::fake_image("1.png", 90, 90);
    app.post("/depot/nimporte").attach("fichiers[]", image()).await.assert_status(404);

    let ia1 = ia(&app, true).await;
    let (id, lien) = lien_d_envoi(&ia1).await;
    for (abime, repare) in [
        ("UPDATE depots SET expire_le = now() - interval '1 second'", "UPDATE depots SET expire_le = now() + interval '5 minutes'"),
        ("UPDATE jetons SET revoque_le = now()", "UPDATE jetons SET revoque_le = NULL"),
        ("UPDATE jetons SET ecrire = false", "UPDATE jetons SET ecrire = true"),
        ("UPDATE documents SET prive = true", "UPDATE documents SET prive = false"),
        ("UPDATE documents SET supprimee_le = now()", "UPDATE documents SET supprimee_le = NULL"),
    ] {
        executer(abime).await;
        app.post(&lien).attach("fichiers[]", image()).await.assert_status(404);
        executer(repare).await;
    }
    app.post(&lien).attach("fichiers[]", image()).await.assert_ok();

    // Un document privé n'existe pas pour une IA, et un jeton de lecture n'envoie rien.
    db::query!("UPDATE documents SET prive = true").update().await.unwrap();
    let demande = format!("async () => codemode.request({{ method: 'POST', path: '/sources/{id}/images' }})");
    let (rate, texte) = ia1.code(&demande).await;
    assert!(rate && texte.contains("Introuvable"), "{texte}");
    let (rate, texte) = ia(&app, false).await.code(&demande).await;
    assert!(rate && texte.contains("seulement lire"), "{texte}");
}
