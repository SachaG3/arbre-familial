use std::path::PathBuf;

use laravel::console::{Console, command};
use laravel::{db, storage};

const LIMITE: u64 = 64 * 1024 * 1024;

/// Copie dans un dossier les documents qui n'y sont pas encore.
#[command("arbre:sauvegarder")]
async fn sauvegarder(dossier: PathBuf, console: &mut Console) -> laravel::Result<()> {
    #[derive(db::FromRow)]
    struct F {
        chemin: String,
    }
    let fichiers: Vec<F> = db::query!("SELECT chemin FROM fichiers ORDER BY id").select_as().await?;
    let (mut copies, mut rates) = (0, 0);
    for f in &fichiers {
        let cible = dossier.join(&f.chemin);
        if tokio::fs::try_exists(&cible).await? {
            continue;
        }
        if let Some(parent) = cible.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        let octets = match storage::get_with_limit(&f.chemin, LIMITE).await {
            Ok(o) => o,
            Err(e) => {
                console.warn(format!("Pas copié : {} ({e})", f.chemin));
                rates += 1;
                continue;
            }
        };
        // D'abord un nom provisoire : une copie coupée au milieu ne passe pas pour une bonne copie.
        let provisoire = cible.with_extension("en-cours");
        tokio::fs::write(&provisoire, octets).await?;
        tokio::fs::rename(&provisoire, &cible).await?;
        copies += 1;
    }
    console.info(format!("{copies} nouveaux documents copiés, {} en tout.", fichiers.len()));
    if rates > 0 {
        return Err(laravel::Error::msg(format!("{rates} documents n’ont pas pu être copiés.")));
    }
    Ok(())
}
