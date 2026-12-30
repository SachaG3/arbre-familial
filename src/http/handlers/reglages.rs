use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, inertia as i};

use crate::acces::{self, Porte, Visiteur};
use crate::jetons;

pub async fn montrer(session: Session) -> laravel::Result<Page> {
    let v = Visiteur::exige(&session)?;
    let depart = acces::reglage("depart").await?;
    let depart = db::query!("SELECT id FROM personnes WHERE cle = {depart}").scalar::<i64>().await?;
    // L'adresse et les jetons ne quittent le serveur que pour l'administrateur.
    let (mail, liste) = if v.admin() { (acces::mail_admin().await?, jetons::tous().await?) } else { (None, Vec::new()) };
    Ok(inertia::render("Reglages", props! { admin => v.admin(), depart_id => depart, mail, jetons => liste }))
}

#[laravel::input]
#[validate(anyone)]
pub struct Mail {
    #[validate(required.message("Écris une adresse e-mail."), max_length(254).message("C’est trop long."))]
    mail: String,
    #[validate(required.message("Écris ton mot de passe actuel."))]
    mot_de_passe: Password,
}

/// Changer l'adresse du compte demande le mot de passe, même en mode administrateur.
pub async fn mail(Valid(form): Valid<Mail>) -> laravel::Result<Redirect> {
    let Some(adresse) = acces::adresse(&form.mail) else { invalid!(mail => "Ce n’est pas une adresse e-mail.") };
    if !acces::ouvre(Porte::Admin, form.mot_de_passe.as_ref()).await? {
        invalid!(mot_de_passe => "Ce n’est pas le bon mot de passe.");
    }
    acces::regler("mail_admin", &adresse).await?;
    i::flash("message", "L’adresse est changée.")?;
    Ok(Redirect::back().status(303))
}

#[laravel::input]
#[validate(anyone)]
pub struct NouveauJeton {
    #[validate(required.message("Donne un nom, par exemple celui de l’IA."), max_length(40).message("C’est trop long."))]
    nom: String,
    #[serde(default)]
    ecrire: bool,
    /// En jours. Zéro : il ne s'arrête jamais tout seul.
    #[validate(min_value(0), max_value(3650))]
    jours: i32,
}

/// Le jeton n'est montré qu'une fois, à l'administrateur qui vient de le créer.
pub async fn creer_jeton(Valid(form): Valid<NouveauJeton>) -> laravel::Result<Redirect> {
    let nom = form.nom.split_whitespace().collect::<Vec<_>>().join(" ");
    let texte = jetons::creer(&nom, form.ecrire, (form.jours > 0).then_some(form.jours)).await?;
    i::flash("jeton", serde_json::json!({ "nom": nom, "texte": texte }))?;
    Ok(Redirect::back().status(303))
}

pub async fn revoquer_jeton(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    laravel::abort_unless(jetons::couper(id).await?, 404)?;
    i::flash("message", "Le jeton ne marche plus.")?;
    Ok(Redirect::back().status(303))
}

#[laravel::input]
#[validate(anyone)]
pub struct Reglages {
    #[validate(required.message("Donne un titre."), max_length(60).message("C’est trop long."))]
    titre: String,
}

pub async fn enregistrer(Valid(form): Valid<Reglages>) -> laravel::Result<Redirect> {
    acces::regler("titre", &form.titre).await?;
    i::flash("message", "C’est enregistré.")?;
    Ok(Redirect::back().status(303))
}

#[laravel::input]
#[validate(anyone)]
pub struct MotDePasse {
    #[validate(required, one_of(["famille", "admin"]))]
    porte: String,
    /// Vide : le site tire une phrase au hasard.
    nouveau: Option<Password>,
}

/// La phrase tirée au hasard n'est montrée qu'une fois, à l'administrateur qui vient de la demander.
pub async fn mot_de_passe(session: Session, Valid(form): Valid<MotDePasse>) -> laravel::Result<Redirect> {
    let mut v = Visiteur::exige(&session)?;
    let porte = if form.porte == "admin" { Porte::Admin } else { Porte::Famille };
    let clair = match &form.nouveau {
        Some(p) if !p.as_ref().is_empty() => {
            if let Err(m) = acces::assez_fort(p.as_ref()) {
                invalid!(nouveau => m);
            }
            None
        }
        _ => Some(acces::phrase(if porte == Porte::Admin { 6 } else { 5 })),
    };
    let choisi = clair.as_deref().or(form.nouveau.as_ref().map(|p| p.as_ref())).unwrap_or_default().to_owned();
    let autre = if porte == Porte::Admin { Porte::Famille } else { Porte::Admin };
    if acces::ouvre(autre, &choisi).await? {
        invalid!(nouveau => "Les deux mots de passe doivent être différents.");
    }
    acces::definir(porte, &choisi).await?;
    // Tout le monde ressort, sauf la personne qui vient de changer le mot de passe.
    v.version = acces::version().await?;
    v.garde(&session);
    if let Some(phrase) = clair {
        i::flash("phrase", serde_json::json!({ "porte": form.porte, "texte": phrase }))?;
    }
    i::flash("message", "Le mot de passe est changé.")?;
    Ok(Redirect::back().status(303))
}
