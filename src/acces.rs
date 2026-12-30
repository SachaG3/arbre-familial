//! L'entrée du site : un mot de passe commun pour la famille, et un second pour l'administrateur.

use laravel::db;
use laravel::hash::{self, Password};
use laravel::prelude::*;
use rand::Rng;
use serde::{Deserialize, Serialize};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

const MOTS: &str = include_str!("donnees/mots.txt");

/// Le mode administrateur se referme tout seul.
pub const DUREE_ADMIN: i64 = 2 * 60 * 60;

/// Ce qu'on garde dans la session d'une personne entrée avec le mot de passe.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Visiteur {
    pub id: String,
    pub nom: Option<String>,
    /// Sa propre fiche dans l'arbre, si la personne s'est reconnue.
    pub moi: Option<i64>,
    /// Change avec le mot de passe : tout le monde doit alors rentrer à nouveau.
    pub version: i64,
    pub admin_jusque: i64,
}

impl Visiteur {
    pub fn de(session: &Session) -> Option<Self> {
        session.get("visiteur")
    }

    /// Le visiteur, ou une erreur 401.
    pub fn exige(session: &Session) -> laravel::Result<Self> {
        Ok(Self::de(session).or_abort(401)?)
    }

    pub fn garde(&self, session: &Session) {
        session.put("visiteur", self);
    }

    pub fn admin(&self) -> bool {
        self.admin_jusque > maintenant()
    }

    pub fn auteur(&self) -> &str {
        self.nom.as_deref().unwrap_or("Quelqu’un")
    }
}

pub fn maintenant() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

pub fn sans_accents(texte: &str) -> String {
    texte.nfd().filter(|c| !is_combining_mark(*c)).collect::<String>().replace('œ', "oe").replace('æ', "ae")
}

/// « Marbre  Jeudi-cerise » et « marbre-jeudi-cerise » ouvrent la même porte.
pub fn normaliser(phrase: &str) -> String {
    sans_accents(&phrase.to_lowercase()).split(|c: char| !c.is_alphanumeric()).filter(|m| !m.is_empty()).collect::<Vec<_>>().join("-")
}

/// Des mots tirés au hasard : facile à dicter au téléphone, impossible à deviner (11 bits par mot).
pub fn phrase(nombre: usize) -> String {
    let mots: Vec<&str> = MOTS.lines().collect();
    let mut hasard = rand::rng();
    (0..nombre).map(|_| mots[hasard.random_range(0..mots.len())]).collect::<Vec<_>>().join("-")
}

pub async fn reglage(cle: &str) -> laravel::Result<Option<String>> {
    Ok(db::query!("SELECT valeur FROM reglages WHERE cle = {cle}").scalar::<String>().await?)
}

pub async fn regler(cle: &str, valeur: &str) -> laravel::Result<()> {
    db::query!("INSERT INTO reglages (cle, valeur) VALUES ({cle}, {valeur}) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur")
        .statement()
        .await?;
    Ok(())
}

pub async fn version() -> laravel::Result<i64> {
    Ok(reglage("version_acces").await?.and_then(|v| v.parse().ok()).unwrap_or(1))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Porte {
    Famille,
    Admin,
}

impl Porte {
    fn cle(self) -> &'static str {
        match self {
            Self::Famille => "mot_famille",
            Self::Admin => "mot_admin",
        }
    }
}

/// Change un mot de passe. Celui de la famille fait sortir tout le monde.
pub async fn definir(porte: Porte, clair: &str) -> laravel::Result<()> {
    let hache = hash::make(&Password::from(normaliser(clair))).await?;
    regler(porte.cle(), hache.as_ref()).await?;
    if porte == Porte::Famille {
        regler("version_acces", &(version().await? + 1).to_string()).await?;
    }
    Ok(())
}

pub async fn defini(porte: Porte) -> laravel::Result<bool> {
    Ok(reglage(porte.cle()).await?.is_some())
}

pub async fn ouvre(porte: Porte, essai: &str) -> laravel::Result<bool> {
    let essai = normaliser(essai);
    if essai.is_empty() || essai.len() > 72 {
        return Ok(false);
    }
    let Some(hache) = reglage(porte.cle()).await? else { return Ok(false) };
    Ok(hash::check(&essai, &hache).await)
}

/// L'adresse e-mail du compte administrateur, si elle est déjà choisie.
pub async fn mail_admin() -> laravel::Result<Option<String>> {
    reglage("mail_admin").await
}

/// « Marie@Exemple.fr » et « marie@exemple.fr » sont la même adresse.
pub fn adresse(mail: &str) -> Option<String> {
    let mail = mail.trim().to_lowercase();
    let (avant, apres) = mail.split_once('@')?;
    let bon = !avant.is_empty()
        && mail.len() <= 254
        && apres.contains('.')
        && !apres.starts_with('.')
        && !apres.ends_with('.')
        && !apres.contains('@')
        && !mail.chars().any(|c| c.is_whitespace() || c.is_control());
    bon.then_some(mail)
}

/// Le compte administrateur : l'adresse et le mot de passe doivent être justes tous les deux.
/// La première fois, l'adresse n'existe pas encore : celle qu'on écrit avec le bon mot de passe devient la sienne.
pub async fn ouvre_admin(mail: &str, essai: &str) -> laravel::Result<bool> {
    // Le mot de passe est toujours vérifié, pour que le temps de réponse ne dise pas si l'adresse est la bonne.
    let mot = ouvre(Porte::Admin, essai).await?;
    let Some(mail) = adresse(mail) else { return Ok(false) };
    match mail_admin().await? {
        Some(connue) => Ok(mot && connue == mail),
        None if mot => {
            regler("mail_admin", &mail).await?;
            Ok(true)
        }
        None => Ok(false),
    }
}

/// Un mot de passe choisi à la main doit résister aussi bien qu'une phrase tirée au hasard.
pub fn assez_fort(clair: &str) -> Result<(), &'static str> {
    let propre = normaliser(clair);
    let mots = propre.split('-').filter(|m| m.len() >= 3).collect::<std::collections::HashSet<_>>().len();
    if propre.len() > 72 {
        Err("C’est trop long : 72 lettres au maximum.")
    } else if propre.len() < 16 {
        Err("C’est trop court : 16 lettres au minimum. Le mieux : quatre ou cinq mots au hasard.")
    } else if mots < 4 && propre.chars().collect::<std::collections::HashSet<_>>().len() < 10 {
        Err("C’est trop simple. Prends quatre ou cinq mots qui n’ont rien à voir entre eux.")
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_phrase_se_tape_comme_on_veut() {
        assert_eq!(normaliser(" Marbre  Jeudi, cérise "), "marbre-jeudi-cerise");
        assert_eq!(MOTS.lines().count(), 2048);
        assert_eq!(phrase(5).split('-').count(), 5);
        assert_ne!(phrase(5), phrase(5));
    }

    #[test]
    fn les_adresses_sont_lues_pareil() {
        assert_eq!(adresse(" Marie@Exemple.fr ").as_deref(), Some("marie@exemple.fr"));
        for faux in ["", "marie", "marie@", "@exemple.fr", "marie@exemple", "ma rie@exemple.fr", "a@b@c.fr"] {
            assert_eq!(adresse(faux), None, "{faux}");
        }
    }

    #[test]
    fn les_mots_de_passe_faibles_sont_refuses() {
        assert!(assez_fort("dupont").is_err());
        assert!(assez_fort("aaaaaaaaaaaaaaaaaaaa").is_err());
        assert!(assez_fort("marbre jeudi cerise patience").is_ok());
    }
}
