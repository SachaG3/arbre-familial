use laravel::http::Download;
use laravel::prelude::*;

use crate::acces::Visiteur;
use crate::{gedcom, lecture};

/// Le format que lisent Geneanet, Gramps, Heredis… Les personnes en vie y restent réduites à leur nom.
pub async fn gedcom(session: Session) -> laravel::Result<Download> {
    let v = Visiteur::exige(&session)?;
    let arbre = lecture::arbre(v.admin()).await?;
    Ok(Download::new("arbre.ged", gedcom::ecrire(&arbre)))
}

pub async fn json(session: Session) -> laravel::Result<Download> {
    let v = Visiteur::exige(&session)?;
    let mut arbre = lecture::arbre(v.admin()).await?;
    arbre["documents"] = lecture::documents(v.admin(), None).await?;
    Ok(Download::new("arbre.json", serde_json::to_string_pretty(&arbre)?))
}
