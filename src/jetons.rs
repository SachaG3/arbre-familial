//! Les jetons qui ouvrent l'arbre aux IA. L'administrateur les crée, les voit et les coupe ; personne d'autre.

use laravel::db;
use rand::Rng;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::acces::Visiteur;

const LETTRES: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/// Un jeton reconnu.
#[derive(Clone, Debug, db::FromRow)]
pub struct Jeton {
    pub id: i64,
    pub nom: String,
    pub ecrire: bool,
}

/// Ce que l'administrateur voit dans les réglages. Jamais le jeton entier.
#[derive(Debug, Serialize, db::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Resume {
    id: i64,
    nom: String,
    debut: String,
    ecrire: bool,
    cree_le: String,
    expire_le: Option<String>,
    utilise_le: Option<String>,
    expire: bool,
}

impl Jeton {
    /// Celui qui signe dans l'historique ce que l'IA fait avec ce jeton.
    pub fn visiteur(&self) -> Visiteur {
        Visiteur { id: format!("jeton-{}", self.id), nom: Some(format!("{} (IA)", self.nom)), ..Visiteur::default() }
    }
}

pub fn empreinte(jeton: &str) -> String {
    Sha256::digest(jeton.as_bytes()).iter().map(|o| format!("{o:02x}")).collect()
}

/// 43 lettres au hasard : impossible à deviner.
pub fn hasard() -> String {
    let mut hasard = rand::rng();
    (0..43).map(|_| char::from(LETTRES[hasard.random_range(0..LETTRES.len())])).collect()
}

/// Crée un jeton et rend son texte. Il n'est gardé nulle part : c'est la seule fois où on le voit.
pub async fn creer(nom: &str, ecrire: bool, jours: Option<i32>) -> laravel::Result<String> {
    let clair = format!("arbre_{}", hasard());
    let (hache, debut) = (empreinte(&clair), &clair[..11]);
    db::query!(
        "INSERT INTO jetons (nom, empreinte, debut, ecrire, expire_le) VALUES ({nom}, {hache}, {debut}, {ecrire}, now() + make_interval(days => {jours}::int))"
    )
    .insert()
    .await?;
    Ok(clair)
}

/// Le jeton présenté, s'il existe, n'est pas coupé et n'a pas expiré.
pub async fn reconnaitre(clair: &str) -> laravel::Result<Option<Jeton>> {
    if !clair.starts_with("arbre_") || clair.len() > 80 {
        return Ok(None);
    }
    let hache = empreinte(clair);
    let jeton: Option<Jeton> =
        db::query!("SELECT id, nom, ecrire FROM jetons WHERE empreinte = {hache} AND revoque_le IS NULL AND (expire_le IS NULL OR expire_le > now())")
            .select_one_as()
            .await?;
    if let Some(j) = &jeton {
        db::query!("UPDATE jetons SET utilise_le = now() WHERE id = {j.id} AND (utilise_le IS NULL OR utilise_le < now() - interval '1 minute')").update().await?;
    }
    Ok(jeton)
}

pub async fn tous() -> laravel::Result<Vec<Resume>> {
    Ok(db::query!(
        "SELECT id, nom, debut, ecrire, to_jsonb(cree_le) #>> '{{}}' AS cree_le, to_jsonb(expire_le) #>> '{{}}' AS expire_le, to_jsonb(utilise_le) #>> '{{}}' AS utilise_le,
            coalesce(expire_le < now(), false) AS expire
         FROM jetons WHERE revoque_le IS NULL ORDER BY id DESC"
    )
    .select_as()
    .await?)
}

pub async fn couper(id: i64) -> laravel::Result<bool> {
    Ok(db::query!("UPDATE jetons SET revoque_le = now() WHERE id = {id} AND revoque_le IS NULL").update().await? > 0)
}
