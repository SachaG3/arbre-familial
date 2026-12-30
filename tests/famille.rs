//! Ce que le site promet à la famille : rien sans mot de passe, rien de perdu, et les personnes en vie protégées.

use app::acces::{self, Porte};
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;

const FAMILLE: &str = "marbre jeudi cerise patience soupape";
const ADMIN: &str = "voyelle tricoter hachoir nitrate dresser fleur";

async fn preparer() {
    acces::definir(Porte::Famille, FAMILLE).await.unwrap();
    acces::definir(Porte::Admin, ADMIN).await.unwrap();
}

/// La session d'une personne déjà entrée.
async fn dedans(qui: &str, admin: bool) -> serde_json::Value {
    json!({ "visiteur": {
        "id": qui, "nom": qui, "moi": null, "version": acces::version().await.unwrap(),
        "admin_jusque": if admin { acces::maintenant() + 600 } else { 0 },
    }})
}

async fn personne(usuel: &str, vie: &str, naissance: Option<i32>) -> i64 {
    let texte = naissance.map(|n| n.to_string());
    db::query!(
        "INSERT INTO personnes (prenoms, usuel, nom, vie, naissance_texte, naissance_annee, naissance_precision, metier, notes)
         VALUES ({usuel}, {usuel}, 'Essai', {vie}, {texte}, {naissance}, 'exacte', 'Gantier', 'Un secret') RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap()
    .unwrap()
}

async fn compter(sql: &'static str) -> i64 {
    db::default_connection().unwrap().query(sql).scalar::<i64>().await.unwrap().unwrap_or(0)
}

#[laravel::test]
async fn tout_est_ferme_sans_mot_de_passe(app: Application) {
    preparer().await;
    let id = personne("Claude", "mort", Some(1936)).await;
    for page in ["/", "/personnes", "/documents", "/historique", "/reglages", "/bienvenue", "/export/arbre.ged", "/export/arbre.json", "/fichiers/1", "/fichiers/1/vignette", "/fichiers/1/telecharger"] {
        app.get(page).await.assert_redirect_to("/entree");
    }
    app.get(&format!("/p/{id}")).await.assert_redirect_to("/entree");
    app.get("/donnees").header("accept", "application/json").await.assert_status(401);
    app.get(&format!("/personnes/{id}/fiche")).header("accept", "application/json").await.assert_status(401);
    for page in ["/personnes", "/liens", "/documents", "/operations/1/annuler", "/admin", "/personnes/1/souvenirs"] {
        app.post(page).json(json!({})).await.assert_status(401);
    }
    app.delete(&format!("/personnes/{id}")).json(json!({})).await.assert_status(401);
    app.put("/reglages/mot-de-passe").json(json!({ "porte": "famille" })).await.assert_status(401);
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE supprimee_le IS NULL").await, 1);
}

#[laravel::test]
async fn on_entre_avec_la_phrase_ecrite_comme_on_veut(app: Application) {
    preparer().await;
    app.post("/entree").form([("mot_de_passe", "marbre jeudi cerise")]).await.assert_redirect().assert_session_missing("visiteur");
    app.post("/entree").form([("mot_de_passe", "Marbre-JEUDI cérise, patience  soupape")]).await.assert_redirect_to("/bienvenue").assert_session_present("visiteur");
}

#[laravel::test]
async fn les_essais_sont_limites(app: Application) {
    preparer().await;
    for _ in 0..6 {
        app.post("/entree").with_ip([203, 0, 113, 7]).form([("mot_de_passe", "faux")]).await.assert_redirect();
    }
    app.post("/entree").with_ip([203, 0, 113, 7]).form([("mot_de_passe", FAMILLE)]).await.assert_status(429);
}

#[laravel::test]
async fn changer_le_mot_de_passe_fait_sortir_tout_le_monde(app: Application) {
    preparer().await;
    let avant = dedans("Annie", false).await;
    app.get("/personnes").with_session(avant.clone()).await.assert_ok();
    acces::definir(Porte::Famille, "anxieux biscuit crypter espiegle").await.unwrap();
    app.get("/personnes").with_session(avant).await.assert_redirect_to("/entree");
}

#[laravel::test]
async fn les_personnes_en_vie_montrent_seulement_leur_nom(app: Application) {
    preparer().await;
    let vivante = personne("Annie", "vivant", Some(1960)).await;
    let peut_etre = personne("Serge", "inconnu", Some(1985)).await;
    let ancien = personne("Louis", "mort", Some(1912)).await;
    let famille = dedans("Marie", false).await;
    let v = app.get("/donnees").header("accept", "application/json").with_session(famille.clone()).await.assert_ok().json();
    let p = |id: i64| v["personnes"].as_array().unwrap().iter().find(|p| p["id"] == id).unwrap().clone();
    for id in [vivante, peut_etre] {
        assert!(p(id)["naissance"].is_null() && p(id)["metier"].is_null(), "{}", p(id));
        assert_eq!(p(id)["masque"], true);
        let f = app.get(&format!("/personnes/{id}/fiche")).header("accept", "application/json").with_session(famille.clone()).await.assert_ok().json();
        assert_eq!(f["notes"], "");
    }
    assert_eq!(p(ancien)["naissance"]["annee"], 1912);
    app.get("/export/arbre.ged").with_session(famille).await.assert_ok().assert_dont_see("1960").assert_see("1912");
    let v = app.get("/donnees").header("accept", "application/json").with_session(dedans("Marie", true).await).await.json();
    assert_eq!(v["personnes"].as_array().unwrap().iter().find(|p| p["id"] == vivante).unwrap()["naissance"]["annee"], 1960);
}

#[laravel::test]
async fn ajouter_un_enfant_puis_annuler(app: Application) {
    preparer().await;
    let pere = personne("Louis", "mort", Some(1912)).await;
    let mere = personne("Louise", "mort", Some(1913)).await;
    let moi = dedans("Marie", false).await;
    app.post("/personnes")
        .with_session(moi.clone())
        .json(json!({ "prenoms": "Claude", "nom": "Essai", "vie": "mort", "naissance": "12/05/1936", "lien": { "genre": "enfant", "personne": pere, "autre_parent": mere } }))
        .await
        .assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM filiations").await, 2);
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE naissance_date = '1936-05-12' AND naissance_texte = '12 mai 1936'").await, 1);
    let op = compter("SELECT max(id) FROM operations").await;

    // Une autre personne de la famille ne peut pas l'annuler, l'auteur oui.
    app.post(&format!("/operations/{op}/annuler")).with_session(dedans("Annie", false).await).json(json!({})).await.assert_status(403);
    app.post(&format!("/operations/{op}/annuler")).with_session(moi.clone()).json(json!({})).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes").await, 2);
    assert_eq!(compter("SELECT count(*) FROM filiations").await, 0);

    // Et l'annulation s'annule aussi.
    let op = compter("SELECT max(id) FROM operations").await;
    app.post(&format!("/operations/{op}/annuler")).with_session(moi).json(json!({})).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes").await, 3);
    assert_eq!(compter("SELECT count(*) FROM filiations").await, 2);
}

#[laravel::test]
async fn on_n_annule_pas_ce_que_quelqu_un_a_retouche_depuis(app: Application) {
    preparer().await;
    let id = personne("Louis", "mort", Some(1912)).await;
    for metier in ["Mégissier", "Plombier"] {
        app.put(&format!("/personnes/{id}")).with_session(dedans("Marie", false).await).json(json!({ "prenoms": "Louis", "vie": "mort", "metier": metier })).await.assert_redirect();
    }
    let premiere = compter("SELECT min(id) FROM operations").await;
    app.post(&format!("/operations/{premiere}/annuler")).with_session(dedans("Marie", false).await).json(json!({})).await.assert_status(422);
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE metier = 'Plombier'").await, 1);
}

#[laravel::test]
async fn seul_l_administrateur_supprime(app: Application) {
    preparer().await;
    let id = personne("Louis", "mort", Some(1912)).await;
    app.delete(&format!("/personnes/{id}")).with_session(dedans("Annie", false).await).json(json!({})).await.assert_status(403);
    app.put("/reglages/mot-de-passe").with_session(dedans("Annie", false).await).json(json!({ "porte": "famille" })).await.assert_status(403);
    app.delete(&format!("/personnes/{id}")).with_session(dedans("Marie", true).await).json(json!({})).await.assert_redirect();
    // Rien n'est effacé pour de vrai.
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE supprimee_le IS NOT NULL").await, 1);
}

#[laravel::test]
async fn personne_n_est_son_propre_ancetre(app: Application) {
    preparer().await;
    let (a, b, c) = (personne("A", "mort", None).await, personne("B", "mort", None).await, personne("C", "mort", None).await);
    let moi = dedans("Marie", false).await;
    let lien = |parent: i64, enfant: i64| json!({ "genre": "enfant", "personne": parent, "avec": enfant });
    app.post("/liens").with_session(moi.clone()).json(lien(a, b)).await.assert_redirect();
    app.post("/liens").with_session(moi.clone()).json(lien(b, c)).await.assert_redirect();
    app.post("/liens").with_session(moi.clone()).json(lien(c, a)).await.assert_status(422);
    app.post("/liens").with_session(moi).json(lien(a, a)).await.assert_status(422);
    assert_eq!(compter("SELECT count(*) FROM filiations").await, 2);
}

#[laravel::test]
async fn un_document_prive_reste_a_l_administrateur(app: Application) {
    preparer().await;
    db::query!("INSERT INTO documents (id, titre, prive) VALUES (900, 'Acte privé', true)").insert().await.unwrap();
    db::query!("INSERT INTO fichiers (id, document_id, chemin, vignette, nom, mime, taille) VALUES (901, 900, 'documents/x.jpg', 'vignettes/x.jpg', 'x.jpg', 'image/jpeg', 3)").insert().await.unwrap();
    laravel::storage::put("documents/x.jpg", "abc").await.unwrap();
    laravel::storage::put("vignettes/x.jpg", "abc").await.unwrap();
    for page in ["/fichiers/901", "/fichiers/901/vignette", "/fichiers/901/telecharger"] {
        app.get(page).with_session(dedans("Annie", false).await).await.assert_not_found();
        app.get(page).with_session(dedans("Marie", true).await).await.assert_ok();
    }
    app.get("/documents").with_session(dedans("Annie", false).await).await.assert_ok().assert_dont_see("Acte priv");
}

#[laravel::test]
async fn les_faux_fichiers_sont_refuses(app: Application) {
    preparer().await;
    let moi = dedans("Marie", false).await;
    app.post("/documents").with_session(moi.clone()).form([("titre", "Piège")]).attach("fichiers[]", Attachment::fake("photo.jpg", 200)).header("accept", "application/json").await.assert_status(422);
    assert_eq!(compter("SELECT count(*) FROM documents").await, 0);
    app.post("/documents").with_session(moi).form([("titre", "Vraie photo")]).attach("fichiers[]", Attachment::fake_image("photo.png", 900, 700)).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM fichiers WHERE mime = 'image/png' AND largeur = 900 AND vignette IS NOT NULL").await, 1);
}

#[laravel::test]
async fn les_entetes_ferment_la_porte_aux_curieux(app: Application) {
    app.get("/entree").await.assert_ok().assert_header("x-robots-tag", "noindex, nofollow, noarchive, noimageindex").assert_header("referrer-policy", "same-origin").assert_header_present("content-security-policy");
}

#[laravel::test]
async fn reunir_deux_fiches_puis_annuler(app: Application) {
    preparer().await;
    let garde = personne("Louis", "mort", None).await;
    let double = personne("Louis", "mort", Some(1912)).await;
    let (pere, enfant, femme) = (personne("Léonard", "mort", None).await, personne("Claude", "mort", None).await, personne("Louise", "mort", None).await);
    db::query!("INSERT INTO filiations (parent_id, enfant_id) VALUES ({pere}, {garde}), ({pere}, {double}), ({double}, {enfant})").insert().await.unwrap();
    db::query!("INSERT INTO unions (a_id, b_id, type) VALUES ({garde}, {femme}, 'couple'), ({femme}, {double}, 'mariage')").insert().await.unwrap();
    db::query!("INSERT INTO souvenirs (personne_id, texte, auteur) VALUES ({double}, 'Il jardinait.', 'Annie')").insert().await.unwrap();
    let vers = format!("/personnes/{garde}/fusionner");
    app.post(&vers).with_session(dedans("Annie", false).await).json(json!({ "double": double })).await.assert_status(403);
    app.post(&vers).with_session(dedans("Marie", true).await).json(json!({ "double": enfant })).await.assert_redirect();
    let op = compter("SELECT max(id) FROM operations").await;
    app.post(&format!("/operations/{op}/annuler")).with_session(dedans("Marie", true).await).json(json!({})).await.assert_redirect();

    app.post(&vers).with_session(dedans("Marie", true).await).json(json!({ "double": double })).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE supprimee_le IS NULL").await, 4);
    assert_eq!(compter("SELECT count(*) FROM filiations WHERE supprimee_le IS NULL").await, 2);
    assert_eq!(compter("SELECT count(*) FROM unions WHERE supprimee_le IS NULL").await, 1);
    assert_eq!(db::query!("SELECT naissance_annee FROM personnes WHERE id = {garde}").scalar::<i32>().await.unwrap(), Some(1912));
    assert_eq!(db::query!("SELECT personne_id FROM souvenirs LIMIT 1").scalar::<i64>().await.unwrap(), Some(garde));

    let op = compter("SELECT max(id) FROM operations").await;
    app.post(&format!("/operations/{op}/annuler")).with_session(dedans("Marie", true).await).json(json!({})).await.assert_redirect();
    assert_eq!(compter("SELECT count(*) FROM personnes WHERE supprimee_le IS NULL").await, 5);
    assert_eq!(compter("SELECT count(*) FROM filiations WHERE supprimee_le IS NULL").await, 3);
    assert_eq!(compter("SELECT count(*) FROM unions WHERE supprimee_le IS NULL").await, 2);
    // Un père et son fils ne peuvent pas être la même personne.
    app.post(&format!("/personnes/{pere}/fusionner")).with_session(dedans("Marie", true).await).json(json!({ "double": enfant })).await.assert_status(422);
}
