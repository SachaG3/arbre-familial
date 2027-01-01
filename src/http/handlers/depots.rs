use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::db;
use serde_json::{Value, json};

use super::documents;
use crate::jetons::{self, Jeton};
use crate::operations;

/// Ouvre un lien d'envoi pour ce document : quinze minutes, une seule fois. Rend la fin de l'adresse.
pub async fn ouvrir(jeton: i64, document: i64) -> laravel::Result<String> {
    db::query!("SELECT id FROM documents WHERE id = {document} AND supprimee_le IS NULL AND NOT prive").scalar::<i64>().await?.or_abort(404)?;
    db::query!("DELETE FROM depots WHERE expire_le < now() - interval '1 day'").delete().await?;
    let cle = jetons::hasard();
    let empreinte = jetons::empreinte(&cle);
    db::query!("INSERT INTO depots (empreinte, document_id, jeton_id) VALUES ({empreinte}, {document}, {jeton})").insert().await?;
    Ok(cle)
}

#[laravel::input]
#[validate(anyone)]
pub struct Depot {
    #[validate(required.message("Joins au moins une image dans « fichiers[] »."), min_items(1).message("Joins au moins une image."), max_items(12).message("12 images au maximum à la fois."), each(max_kilobytes(25600).message("Une image dépasse 25 Mo.")))]
    fichiers: Vec<UploadedFile>,
}

#[derive(db::FromRow)]
struct Ouvert {
    document: i64,
    titre: String,
    jeton: i64,
    nom: String,
}

/// Un envoi refusé défait tout : le lien reste bon jusqu'à la fin de ses quinze minutes.
pub async fn recevoir(Params(cle): Params<String>, Valid(form): Valid<Depot>) -> laravel::Result<Json<Value>> {
    let empreinte = jetons::empreinte(&cle);
    db::transaction(async |_| {
        let ouvert: Option<Ouvert> = db::query!(
            "UPDATE depots p SET utilise_le = now() FROM documents d, jetons j
             WHERE p.empreinte = {empreinte} AND p.utilise_le IS NULL AND p.expire_le > now()
                AND d.id = p.document_id AND d.supprimee_le IS NULL AND NOT d.prive
                AND j.id = p.jeton_id AND j.ecrire AND j.revoque_le IS NULL AND (j.expire_le IS NULL OR j.expire_le > now())
             RETURNING d.id AS document, d.titre, j.id AS jeton, j.nom"
        )
        .select_one_as()
        .await?;
        let Ouvert { document, titre, jeton, nom } = ouvert.or_abort(404)?;
        let n = form.fichiers.len();
        let quoi = if n > 1 { format!("{n} images") } else { "une image".to_owned() };
        let qui = Jeton { id: jeton, nom, ecrire: true }.visiteur();
        operations::ouvrir(&qui, "modification", &format!("a ajouté {quoi} au document « {titre} »"), None, Some(document)).await?;
        documents::joindre(document, &form.fichiers).await?;
        Ok(Json(json!({ "document": document, "images": n })))
    })
    .await
}
