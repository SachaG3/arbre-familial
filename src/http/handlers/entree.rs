use laravel::db;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::acces::{self, DUREE_ADMIN, Porte, Visiteur};

pub async fn montrer(session: Session) -> laravel::Result<Response> {
    if let Some(v) = Visiteur::de(&session)
        && v.version == acces::version().await?
    {
        return Ok(Redirect::to("/").into_response());
    }
    let pret = acces::defini(Porte::Famille).await?;
    Ok(inertia::render("Entree", props! { pret, premiere => acces::mail_admin().await?.is_none() }).into_response())
}

#[laravel::input]
#[validate(anyone)]
pub struct Entree {
    #[validate(required.message("Écris le mot de passe de la famille."))]
    mot_de_passe: Password,
}

pub async fn entrer(session: Session, Valid(form): Valid<Entree>) -> laravel::Result<Redirect> {
    let essai: &str = form.mot_de_passe.as_ref();
    if !acces::ouvre(Porte::Famille, essai).await? {
        tracing::warn!("mot de passe refusé");
        invalid!(mot_de_passe => "Ce n’est pas le bon mot de passe.");
    }
    ouvrir(&session, false).await
}

#[laravel::input]
#[validate(anyone)]
pub struct Compte {
    #[validate(required.message("Écris ton adresse e-mail."), max_length(254).message("C’est trop long."))]
    mail: String,
    #[validate(required.message("Écris ton mot de passe."))]
    mot_de_passe: Password,
}

const REFUS: &str = "L’adresse ou le mot de passe ne va pas.";

/// L'administrateur entre directement avec son compte, sans le mot de passe de la famille.
pub async fn entrer_admin(session: Session, Valid(form): Valid<Compte>) -> laravel::Result<Redirect> {
    if !acces::ouvre_admin(&form.mail, form.mot_de_passe.as_ref()).await? {
        tracing::warn!("compte administrateur refusé");
        invalid!(mot_de_passe => REFUS);
    }
    ouvrir(&session, true).await
}

async fn ouvrir(session: &Session, admin: bool) -> laravel::Result<Redirect> {
    let retour: Option<String> = session.get("retour");
    // Un nouvel identifiant de session à l'entrée : un identifiant volé avant ne sert à rien.
    session.invalidate()?;
    let visiteur = Visiteur {
        id: laravel::str::uuid().to_string(),
        version: acces::version().await?,
        admin_jusque: if admin { acces::maintenant() + DUREE_ADMIN } else { 0 },
        ..Visiteur::default()
    };
    visiteur.garde(session);
    let retour = retour.filter(|r| r.starts_with('/') && !r.starts_with("//") && !r.contains('\\') && !r.starts_with("/bienvenue"));
    if let Some(r) = &retour {
        session.put("retour", r);
    }
    Ok(Redirect::to("/bienvenue").status(303))
}

pub async fn sortir(session: Session) -> laravel::Result<Redirect> {
    session.invalidate()?;
    Ok(Redirect::to("/entree").status(303))
}

pub async fn bienvenue(session: Session) -> laravel::Result<Page> {
    let v = Visiteur::exige(&session)?;
    #[derive(db::FromRow, serde::Serialize)]
    struct Vivant {
        id: i64,
        nom: String,
    }
    let vivants: Vec<Vivant> =
        db::query!("SELECT id, concat_ws(' ', usuel, nom) AS nom FROM personnes WHERE vie = 'vivant' AND supprimee_le IS NULL ORDER BY usuel, nom")
            .select_as()
            .await?;
    Ok(inertia::render("Bienvenue", props! { vivants, nom => v.nom, moi => v.moi }))
}

#[laravel::input]
#[validate(anyone)]
pub struct Identite {
    #[validate(max_length(60).message("Ce nom est trop long."))]
    nom: Option<String>,
    moi: Option<i64>,
}

pub async fn se_nommer(session: Session, Valid(form): Valid<Identite>) -> laravel::Result<Redirect> {
    let mut v = Visiteur::exige(&session)?;
    let fiche = match form.moi {
        Some(id) => crate::operations::nom_de(id).await?,
        None => None,
    };
    let nom = form.nom.map(|n| n.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|n| !n.is_empty()).or_else(|| fiche.clone());
    let Some(nom) = nom else {
        invalid!(nom => "Choisis ton nom dans la liste, ou écris ton prénom.");
    };
    v.nom = Some(nom);
    v.moi = fiche.and(form.moi);
    v.garde(&session);
    Ok(Redirect::to(session.pull::<String>("retour").unwrap_or_else(|| "/".to_owned())).status(303))
}

pub async fn devenir_admin(session: Session, Valid(form): Valid<Compte>) -> laravel::Result<Redirect> {
    let mut v = Visiteur::exige(&session)?;
    if !acces::ouvre_admin(&form.mail, form.mot_de_passe.as_ref()).await? {
        tracing::warn!("compte administrateur refusé");
        invalid!(mot_de_passe => REFUS);
    }
    session.regenerate()?;
    v.admin_jusque = acces::maintenant() + DUREE_ADMIN;
    v.garde(&session);
    inertia::flash("message", "Mode administrateur ouvert pour 2 heures.")?;
    Ok(Redirect::back().status(303))
}

pub async fn quitter_admin(session: Session) -> laravel::Result<Redirect> {
    let mut v = Visiteur::exige(&session)?;
    v.admin_jusque = 0;
    v.garde(&session);
    Ok(Redirect::back().status(303))
}
