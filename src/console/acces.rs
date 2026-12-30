use laravel::console::{Console, command};

use crate::acces::{self, Porte};

/// Crée les deux mots de passe au premier lancement, et les affiche une seule fois.
#[command("acces:initialiser")]
async fn initialiser(console: &mut Console) -> laravel::Result<()> {
    for (porte, nom, mots) in [(Porte::Famille, "Famille", 5), (Porte::Admin, "Administrateur", 6)] {
        if acces::defini(porte).await? {
            continue;
        }
        let phrase = acces::phrase(mots);
        acces::definir(porte, &phrase).await?;
        console.line(format!("{nom} : {phrase}"));
    }
    Ok(())
}

/// Change l'adresse e-mail de l'administrateur.
#[command("acces:mail")]
async fn mail(adresse: String, console: &mut Console) -> laravel::Result<()> {
    let Some(mail) = acces::adresse(&adresse) else { return Err(laravel::Error::msg("Ce n’est pas une adresse e-mail.")) };
    acces::regler("mail_admin", &mail).await?;
    console.line("L’adresse de l’administrateur est changée.");
    Ok(())
}

/// Tire un nouveau mot de passe (`famille` ou `admin`) et l'affiche.
#[command("acces:changer")]
async fn changer(porte: String, console: &mut Console) -> laravel::Result<()> {
    let (porte, mots) = match porte.as_str() {
        "famille" => (Porte::Famille, 5),
        "admin" => (Porte::Admin, 6),
        _ => return Err(laravel::Error::msg("Écris « famille » ou « admin ».")),
    };
    let phrase = acces::phrase(mots);
    acces::definir(porte, &phrase).await?;
    console.line(phrase);
    Ok(())
}
