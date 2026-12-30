use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::acces::Visiteur;
use crate::lecture;

pub async fn arbre() -> Page {
    inertia::render("Arbre", props! {})
}

pub async fn personnes() -> Page {
    inertia::render("Personnes", props! {})
}

pub async fn documents(session: Session) -> laravel::Result<Page> {
    let v = Visiteur::exige(&session)?;
    Ok(inertia::render("Documents", props! { documents => lecture::documents(v.admin(), None).await? }))
}

/// L'arbre en léger, chargé une fois puis gardé par le navigateur tant que rien ne change.
pub async fn donnees(session: Session) -> laravel::Result<Json<serde_json::Value>> {
    let v = Visiteur::exige(&session)?;
    Ok(Json(lecture::arbre(v.admin()).await?))
}

pub async fn fiche(session: Session, Params(id): Params<i64>) -> laravel::Result<Json<serde_json::Value>> {
    let v = Visiteur::exige(&session)?;
    Ok(Json(lecture::fiche(id, v.admin(), &v.id).await?.or_abort(404)?))
}

/// Une adresse courte à partager : `/p/42`.
pub async fn lien_court(Params(id): Params<i64>) -> Redirect {
    Redirect::to(format!("/?de={id}&fiche={id}"))
}
