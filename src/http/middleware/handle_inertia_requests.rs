use laravel::db;
use laravel::inertia::{self, Props, props};
use laravel::prelude::*;

use crate::acces::{self, Visiteur};

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let visiteur = request.session().ok().and_then(Visiteur::de);
        let titre = acces::reglage("titre").await?.unwrap_or_else(|| "Notre arbre".to_owned());
        let Some(v) = visiteur else {
            return Ok(props! { titre });
        };
        // Quand ce numéro change, le navigateur recharge l'arbre.
        let version = db::query!("SELECT coalesce(max(id), 0) FROM operations").scalar::<i64>().await?.unwrap_or(0);
        let depart = db::query!("SELECT p.id FROM reglages r JOIN personnes p ON p.cle = r.valeur WHERE r.cle = 'depart'").scalar::<i64>().await?;
        Ok(props! {
            titre,
            version,
            depart,
            premiere => acces::mail_admin().await?.is_none(),
            visiteur => serde_json::json!({ "nom": v.nom, "moi": v.moi, "admin": v.admin() }),
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Erreur")
    }
}
