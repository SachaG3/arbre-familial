use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::acces::Visiteur;
use crate::lecture;
use crate::operations::{self, Annulation};

#[laravel::query]
pub struct Suite {
    avant: Option<i64>,
}

pub async fn montrer(session: Session, Query(suite): Query<Suite>) -> laravel::Result<Page> {
    let v = Visiteur::exige(&session)?;
    let seances = lecture::seances(v.admin(), &v.id, suite.avant).await?;
    let corbeille = if v.admin() { lecture::corbeille().await? } else { serde_json::json!([]) };
    Ok(inertia::render("Historique", props! { seances, corbeille, avant => suite.avant }))
}

/// Chacun peut défaire ce qu'il a fait pendant sa visite ; l'administrateur peut tout défaire.
pub async fn annuler(session: Session, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let visiteur = laravel::db::query!("SELECT coalesce(visiteur, '') FROM operations WHERE id = {id}").scalar::<String>().await?.or_abort(404)?;
    laravel::abort_unless(qui.admin() || visiteur == qui.id, 403)?;
    match operations::annuler(id, &qui).await? {
        Annulation::Faite => inertia::flash("message", "C’est annulé.")?,
        Annulation::Deja => inertia::flash("message", "C’était déjà annulé.")?,
        Annulation::Vide => invalid!(annuler => "Il n’y a rien à annuler ici."),
        Annulation::Retouche => {
            invalid!(annuler => "Quelqu’un a changé la même chose depuis. Annule d’abord le changement le plus récent.");
        }
    }
    Ok(Redirect::back().status(303))
}

#[laravel::input]
#[validate(anyone)]
pub struct Seance {
    dernier: i64,
}

fn compte(n: i64) -> String {
    format!("{n} changement{}", if n > 1 { "s" } else { "" })
}

fn raconter(retour: &operations::Retour) -> laravel::Result<()> {
    let mut texte = match retour.faits {
        0 => "Rien n’a été annulé.".to_owned(),
        n => format!("C’est fait : {} annulé{}.", compte(n), if n > 1 { "s" } else { "" }),
    };
    if !retour.restes.is_empty() {
        let n = retour.restes.len();
        texte += &format!(" {} gardé{}, parce que quelqu’un a continué dessus.", compte(n as i64), if n > 1 { "s" } else { "" });
    }
    inertia::flash("message", texte)
}

/// Réservé à l'administrateur : défait tout ce qu'une personne ou une IA a fait pendant une session.
pub async fn annuler_seance(session: Session, Params(premier): Params<i64>, Valid(form): Valid<Seance>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    #[derive(laravel::db::FromRow)]
    struct Debut {
        visiteur: String,
        auteur: String,
    }
    let d: Debut = laravel::db::query!("SELECT visiteur, auteur FROM operations WHERE id = {premier} AND visiteur IS NOT NULL").select_one_as().await?.or_abort(404)?;
    let resume = format!("a annulé la session de {}", d.auteur);
    raconter(&operations::annuler_plusieurs(premier, Some(form.dernier), Some(&d.visiteur), &qui, &resume).await?)?;
    Ok(Redirect::to("/historique").status(303))
}

/// Réservé à l'administrateur : remet l'arbre comme il était juste avant ce changement, pour tout le monde.
pub async fn revenir(session: Session, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let quoi = laravel::db::query!("SELECT auteur || ' ' || resume FROM operations WHERE id = {id}").scalar::<String>().await?.or_abort(404)?;
    let resume = format!("a remis l’arbre comme avant ce changement : {quoi}");
    raconter(&operations::annuler_plusieurs(id, None, None, &qui, &resume).await?)?;
    Ok(Redirect::to("/historique").status(303))
}
