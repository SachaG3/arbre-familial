use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, inertia, storage};

use crate::acces::Visiteur;
use crate::fichiers::{self, Fichier};
use crate::operations;

const TYPES: [&str; 8] = ["naissance", "mariage", "deces", "recensement", "militaire", "photo", "lettre", "autre"];

#[laravel::input]
#[validate(anyone)]
pub struct Document {
    #[validate(required.message("Donne un titre."), max_length(200).message("C’est trop long."))]
    titre: String,
    #[validate(max_length(200).message("C’est trop long."))]
    sous_titre: Option<String>,
    r#type: Option<String>,
    #[validate(max_length(6000).message("C’est trop long."))]
    description: Option<String>,
    #[validate(max_length(400).message("C’est trop long."))]
    source: Option<String>,
    #[validate(max_length(800).message("C’est trop long."))]
    url: Option<String>,
    #[serde(default)]
    prive: bool,
    #[serde(default)]
    #[validate(max_items(200).message("C’est trop de personnes pour un seul document."))]
    personnes: Vec<i64>,
    #[serde(default)]
    #[validate(max_items(12).message("12 fichiers au maximum à la fois."), each(max_kilobytes(25600).message("Un fichier dépasse 25 Mo.")))]
    fichiers: Vec<UploadedFile>,
}

fn verifier(form: &Document) -> laravel::Result<String> {
    if let Some(u) = &form.url
        && !(u.starts_with("https://") || u.starts_with("http://"))
    {
        invalid!(url => "Colle une adresse qui commence par https://");
    }
    Ok(form.r#type.clone().filter(|t| TYPES.contains(&t.as_str())).unwrap_or_else(|| "autre".to_owned()))
}

async fn lier(document: i64, personnes: &[i64]) -> laravel::Result<()> {
    if personnes.is_empty() {
        db::query!("DELETE FROM document_personne WHERE document_id = {document}").delete().await?;
        return Ok(());
    }
    db::query!("DELETE FROM document_personne WHERE document_id = {document} AND personne_id NOT IN ({...personnes})").delete().await?;
    db::query!(
        "INSERT INTO document_personne (document_id, personne_id) SELECT {document}, id FROM personnes WHERE id IN ({...personnes}) AND supprimee_le IS NULL ON CONFLICT DO NOTHING"
    )
    .statement()
    .await?;
    Ok(())
}

/// Range les fichiers envoyés. En cas de refus, toute l'opération est défaite.
pub async fn joindre(document: i64, envois: &[UploadedFile]) -> laravel::Result<()> {
    let mut position = db::query!("SELECT coalesce(max(position), 0)::bigint FROM fichiers WHERE document_id = {document}").scalar::<i64>().await?.unwrap_or(0) as i32;
    for (i, envoi) in envois.iter().enumerate() {
        position += 1;
        let nom: String = envoi.client_name().chars().filter(|c| !c.is_control()).take(160).collect();
        let octets = envoi.bytes().await?.to_vec();
        if let Err(message) = fichiers::ranger(octets, Fichier { document: Some(document), nom: &nom, legende: None, position }).await? {
            invalid!(fichiers => format!("Fichier {} : {message}", i + 1));
        }
    }
    Ok(())
}

pub async fn ajouter(session: Session, Valid(form): Valid<Document>) -> laravel::Result<Redirect> {
    if form.fichiers.is_empty() && form.url.is_none() && form.description.is_none() {
        invalid!(fichiers => "Ajoute au moins un fichier, un lien ou un texte.");
    }
    creer(&Visiteur::exige(&session)?, form).await?;
    inertia::flash("message", "Le document est ajouté.")?;
    Ok(Redirect::back().status(303))
}

pub async fn creer(qui: &Visiteur, form: Document) -> laravel::Result<i64> {
    let genre = verifier(&form)?;
    let Document { titre, sous_titre, description, source, url, prive, personnes, fichiers, .. } = form;
    let description = description.unwrap_or_default();
    let prive = prive && qui.admin();
    let auteur = qui.auteur();
    let premiere = personnes.first().copied();
    db::transaction(async |_| {
        let op = operations::ouvrir(qui, "document", &format!("a ajouté le document « {titre} »"), premiere, None).await?;
        let id = db::query!(
            "INSERT INTO documents (titre, sous_titre, type, description, source, url, prive, ajoute_par)
             VALUES ({titre}, {sous_titre}, {genre}, {description}, {source}, {url}, {prive}, {auteur}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        operations::viser(op, None, Some(id)).await?;
        lier(id, &personnes).await?;
        joindre(id, &fichiers).await?;
        Ok(id)
    })
    .await
}

pub async fn modifier(session: Session, Params(id): Params<i64>, Valid(form): Valid<Document>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let genre = verifier(&form)?;
    let etat = db::query!("SELECT prive FROM documents WHERE id = {id} AND supprimee_le IS NULL").scalar::<bool>().await?.or_abort(404)?;
    laravel::abort_unless(!etat || qui.admin(), 404)?;
    let Document { titre, sous_titre, description, source, url, prive, personnes, fichiers, .. } = form;
    let description = description.unwrap_or_default();
    let prive = if qui.admin() { prive } else { etat };
    let premiere = personnes.first().copied();
    db::transaction(async |_| {
        operations::ouvrir(&qui, "modification", &format!("a modifié le document « {titre} »"), premiere, Some(id)).await?;
        db::query!(
            "UPDATE documents SET titre = {titre}, sous_titre = {sous_titre}, type = {genre}, description = {description}, source = {source}, url = {url}, prive = {prive},
                empreinte = CASE WHEN empreinte IS NULL THEN NULL ELSE 'famille' END, modifie_le = now() WHERE id = {id}"
        )
        .update()
        .await?;
        lier(id, &personnes).await?;
        joindre(id, &fichiers).await
    })
    .await?;
    inertia::flash("message", "C’est enregistré.")?;
    Ok(Redirect::back().status(303))
}

pub async fn supprimer(session: Session, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let titre = db::query!("SELECT titre FROM documents WHERE id = {id} AND supprimee_le IS NULL").scalar::<String>().await?.or_abort(404)?;
    db::transaction(async |_| {
        operations::ouvrir(&qui, "suppression", &format!("a supprimé le document « {titre} »"), None, Some(id)).await?;
        db::query!("UPDATE personnes SET photo_id = NULL WHERE photo_id IN (SELECT id FROM fichiers WHERE document_id = {id})").update().await?;
        db::query!("UPDATE documents SET supprimee_le = now(), modifie_le = now() WHERE id = {id}").update().await?;
        Ok(())
    })
    .await?;
    inertia::flash("message", "Le document est supprimé. Tu peux annuler dans l’historique.")?;
    Ok(Redirect::back().status(303))
}

#[derive(db::FromRow)]
struct Range {
    chemin: String,
    vignette: Option<String>,
    nom: String,
    mime: String,
}

async fn trouver(id: i64, admin: bool) -> laravel::Result<Range> {
    let f: Option<Range> = db::query!(
        "SELECT f.chemin, f.vignette, f.nom, f.mime FROM fichiers f LEFT JOIN documents d ON d.id = f.document_id
         WHERE f.id = {id} AND f.supprimee_le IS NULL AND (d.id IS NULL OR (d.supprimee_le IS NULL AND ({admin} OR NOT d.prive)))"
    )
    .select_one_as()
    .await?;
    Ok(f.or_abort(404)?)
}

/// Les fichiers ne sont jamais publics : ils passent par ici, après la vérification du mot de passe.
pub async fn fichier(session: Session, Params(id): Params<i64>) -> laravel::Result<Response> {
    let v = Visiteur::exige(&session)?;
    let f = trouver(id, v.admin()).await?;
    let reponse = storage::response(&f.chemin)?.content_type(&f.mime).name(&f.nom).into_response();
    Ok(reponse.with_header("cache-control", "private, max-age=86400"))
}

pub async fn telecharger(session: Session, Params(id): Params<i64>) -> laravel::Result<Response> {
    let v = Visiteur::exige(&session)?;
    let f = trouver(id, v.admin()).await?;
    let reponse = storage::download(&f.chemin)?.content_type(&f.mime).name(&f.nom).into_response();
    Ok(reponse.with_header("cache-control", "private, no-store"))
}

pub async fn vignette(session: Session, Params(id): Params<i64>) -> laravel::Result<Response> {
    let v = Visiteur::exige(&session)?;
    let f = trouver(id, v.admin()).await?;
    let chemin = f.vignette.or_abort(404)?;
    let reponse = storage::response(&chemin)?.content_type("image/jpeg").into_response();
    Ok(reponse.with_header("cache-control", "private, max-age=604800"))
}
