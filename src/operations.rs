//! Chaque geste de la famille est noté : qui, quoi, quand. Les déclencheurs de la base gardent
//! l'état d'avant de chaque ligne touchée, ce qui permet de tout annuler.

use laravel::db;

use crate::acces::Visiteur;

/// À appeler au début d'une transaction : tout ce qui suit est noté sous cette opération.
pub async fn ouvrir(qui: &Visiteur, genre: &str, resume: &str, personne: Option<i64>, document: Option<i64>) -> laravel::Result<i64> {
    let (auteur, visiteur, admin) = (qui.auteur(), &qui.id, qui.admin());
    let op = db::query!(
        "SELECT ouvrir_operation({auteur}::text, {visiteur}::text, {admin}, {genre}::text, {resume}::text, {personne}::bigint, {document}::bigint)"
    )
    .scalar::<i64>()
    .await?;
    Ok(op.unwrap_or_default())
}

/// Rattache l'opération à la personne ou au document qu'elle vient de créer.
pub async fn viser(operation: i64, personne: Option<i64>, document: Option<i64>) -> laravel::Result<()> {
    db::query!("UPDATE operations SET personne_id = coalesce({personne}::bigint, personne_id), document_id = coalesce({document}::bigint, document_id) WHERE id = {operation}")
        .update()
        .await?;
    Ok(())
}

pub enum Annulation {
    Faite,
    Deja,
    Retouche,
    Vide,
}

pub async fn annuler(operation: i64, qui: &Visiteur) -> laravel::Result<Annulation> {
    let (auteur, visiteur, admin) = (qui.auteur(), &qui.id, qui.admin());
    let etat = db::transaction(async |_| {
        db::query!("SELECT annuler_operation({operation}::bigint, {auteur}::text, {visiteur}::text, {admin})").scalar::<String>().await
    })
    .await?;
    Ok(match etat.as_deref() {
        Some("ok") => Annulation::Faite,
        Some("retouche") => Annulation::Retouche,
        Some("vide") => Annulation::Vide,
        _ => Annulation::Deja,
    })
}

/// Ce qu'une annulation groupée a pu faire, et ce qui est resté parce que quelqu'un l'a retouché depuis.
#[derive(serde::Deserialize)]
pub struct Retour {
    pub faits: i64,
    pub restes: Vec<String>,
}

/// Défait d'un coup les opérations `premier..=dernier`. `vise` : seulement celles d'une visite.
pub async fn annuler_plusieurs(premier: i64, dernier: Option<i64>, vise: Option<&str>, qui: &Visiteur, resume: &str) -> laravel::Result<Retour> {
    let (auteur, visiteur, admin) = (qui.auteur(), &qui.id, qui.admin());
    #[derive(db::FromRow)]
    struct Ligne {
        #[db(json)]
        v: Retour,
    }
    let ligne: Option<Ligne> = db::transaction(async |_| {
        Ok(db::query!(
            "SELECT annuler_plusieurs({premier}::bigint, {dernier}::bigint, {vise}::text, {auteur}::text, {visiteur}::text, {admin}, {resume}::text) AS v"
        )
        .select_one_as()
        .await?)
    })
    .await?;
    Ok(ligne.map_or(Retour { faits: 0, restes: Vec::new() }, |l| l.v))
}

/// « Marie Dupont »
pub async fn nom_de(personne: i64) -> laravel::Result<Option<String>> {
    Ok(db::query!("SELECT concat_ws(' ', usuel, nom) FROM personnes WHERE id = {personne} AND supprimee_le IS NULL").scalar::<String>().await?)
}
