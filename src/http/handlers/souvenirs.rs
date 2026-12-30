use laravel::prelude::*;
use laravel::{db, inertia};

use crate::acces::Visiteur;
use crate::operations;

#[laravel::input]
#[validate(anyone)]
pub struct Souvenir {
    #[validate(required.message("Écris quelque chose."), max_length(4000).message("C’est trop long : 4000 lettres au maximum."))]
    texte: String,
}

pub async fn ajouter(session: Session, Params(id): Params<i64>, Valid(form): Valid<Souvenir>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let nom = operations::nom_de(id).await?.or_abort(404)?;
    let (texte, auteur) = (form.texte, qui.auteur());
    db::transaction(async |_| {
        operations::ouvrir(&qui, "souvenir", &format!("a écrit un souvenir sur {nom}"), Some(id), None).await?;
        db::query!("INSERT INTO souvenirs (personne_id, texte, auteur) VALUES ({id}, {texte}, {auteur})").insert().await?;
        Ok(())
    })
    .await?;
    inertia::flash("message", "Ton souvenir est gardé.")?;
    Ok(Redirect::back().status(303))
}

/// On retire son propre souvenir ; l'administrateur peut tous les retirer.
pub async fn supprimer(session: Session, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    #[derive(db::FromRow)]
    struct S {
        personne: i64,
        nom: String,
        a_moi: bool,
    }
    let visiteur = &qui.id;
    let s: S = db::query!(
        "SELECT s.personne_id AS personne, concat_ws(' ', p.usuel, p.nom) AS nom, EXISTS (SELECT 1 FROM journal j JOIN operations o ON o.id = j.operation_id
            WHERE j.relation = 'souvenirs' AND j.ligne = s.id AND j.genre = 'I' AND o.visiteur = {visiteur}) AS a_moi
         FROM souvenirs s JOIN personnes p ON p.id = s.personne_id WHERE s.id = {id} AND s.supprimee_le IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    laravel::abort_unless(s.a_moi || qui.admin(), 403)?;
    db::transaction(async |_| {
        operations::ouvrir(&qui, "suppression", &format!("a retiré un souvenir sur {}", s.nom), Some(s.personne), None).await?;
        db::query!("UPDATE souvenirs SET supprimee_le = now() WHERE id = {id}").update().await?;
        Ok(())
    })
    .await?;
    Ok(Redirect::back().status(303))
}
