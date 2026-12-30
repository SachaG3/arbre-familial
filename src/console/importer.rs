use std::path::PathBuf;

use laravel::console::{Console, command};

use crate::import;

/// Importe un arbre depuis un dossier (arbre.json et ses documents). Se relance sans créer de doublons.
#[command("arbre:importer")]
async fn importer(dossier: PathBuf, console: &mut Console) -> laravel::Result<()> {
    let bilan = import::importer(&dossier, |ligne| println!("{ligne}")).await?;
    console.info(format!(
        "Import terminé : {} ajouts, {} mises à jour, {} inchangés, {} images. Gardés comme la famille les a corrigés : {}.",
        bilan.ajoutees, bilan.mises_a_jour, bilan.inchangees, bilan.images, bilan.gardees
    ));
    for souci in &bilan.soucis {
        console.warn(souci);
    }
    Ok(())
}
