use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, inertia};

use crate::acces::Visiteur;
use crate::dates::{self, Quand};
use crate::http::handlers::liens::{self, Lien};
use crate::operations;

#[laravel::input]
#[validate(anyone)]
pub struct Personne {
    #[validate(required.message("Écris au moins un prénom."), max_length(160).message("C’est trop long."))]
    prenoms: String,
    #[validate(max_length(80).message("C’est trop long."))]
    usuel: Option<String>,
    #[validate(max_length(120).message("C’est trop long."))]
    nom: Option<String>,
    #[validate(max_length(120).message("C’est trop long."))]
    nom_usage: Option<String>,
    #[validate(max_length(120).message("C’est trop long."))]
    autre_nom: Option<String>,
    #[validate(max_length(60).message("C’est trop long."))]
    distinction: Option<String>,
    #[validate(one_of(["M", "F"]).message("Choisis dans la liste."))]
    sexe: Option<String>,
    branche: Option<i64>,
    #[validate(required, one_of(["vivant", "mort", "inconnu"]).message("Choisis dans la liste."))]
    vie: String,
    #[validate(max_length(80).message("C’est trop long."))]
    naissance: Option<String>,
    #[validate(max_length(160).message("C’est trop long."))]
    naissance_lieu: Option<String>,
    #[validate(max_length(80).message("C’est trop long."))]
    mort: Option<String>,
    #[validate(max_length(160).message("C’est trop long."))]
    mort_lieu: Option<String>,
    #[validate(max_length(240).message("C’est trop long."))]
    metier: Option<String>,
    #[validate(max_length(8000).message("C’est trop long : 8000 lettres au maximum."))]
    notes: Option<String>,
    #[serde(default)]
    details_visibles: bool,
    /// À l'ajout : à qui cette personne est reliée, et comment.
    lien: Option<Lien>,
}

struct Propre {
    usuel: String,
    vie: String,
    naissance: Option<Quand>,
    mort: Option<Quand>,
}

fn nettoyer(form: &Personne) -> laravel::Result<Propre> {
    let naissance = match dates::lire(form.naissance.as_deref().unwrap_or("")) {
        Ok(d) => d,
        Err(m) => invalid!(naissance => m),
    };
    let mort = match dates::lire(form.mort.as_deref().unwrap_or("")) {
        Ok(d) => d,
        Err(m) => invalid!(mort => m),
    };
    if let (Some(n), Some(m)) = (&naissance, &mort)
        && let (Some(a), Some(b)) = (n.annee, m.annee)
    {
        if m.precision != "avant" && b < a {
            invalid!(mort => "La mort est avant la naissance.");
        }
        if m.precision == "exacte" && n.precision == "exacte" && b - a > 122 {
            invalid!(mort => "Cela ferait plus de 122 ans. Vérifie les deux dates.");
        }
    }
    let annee_max = 2100;
    if naissance.as_ref().and_then(|n| n.annee).is_some_and(|a| a > annee_max) {
        invalid!(naissance => "Cette année est dans le futur.");
    }
    // Une date de mort suffit à savoir que la personne est morte.
    let vie = if mort.as_ref().is_some_and(|m| m.precision != "apres") { "mort".to_owned() } else { form.vie.clone() };
    let usuel = form.usuel.clone().unwrap_or_else(|| form.prenoms.split_whitespace().next().unwrap_or(&form.prenoms).to_owned());
    Ok(Propre { usuel, vie, naissance, mort })
}

fn morceaux(q: &Option<Quand>) -> (Option<String>, Option<String>, Option<i32>, Option<String>) {
    q.as_ref().map_or((None, None, None, None), |q| (Some(q.texte.clone()), q.date.clone(), q.annee, Some(q.precision.to_owned())))
}

pub async fn ajouter(session: Session, Valid(form): Valid<Personne>) -> laravel::Result<Redirect> {
    let (id, entier) = creer(&Visiteur::exige(&session)?, form).await?;
    inertia::flash("message", format!("{entier} est dans l’arbre."))?;
    inertia::flash("ajoutee", id)?;
    Ok(Redirect::back().status(303))
}

/// Ajoute une personne, et la relie si on dit à qui. Rend son numéro et son nom.
pub async fn creer(qui: &Visiteur, form: Personne) -> laravel::Result<(i64, String)> {
    let propre = nettoyer(&form)?;
    let Personne { prenoms, nom, nom_usage, autre_nom, distinction, sexe, branche, naissance_lieu, mort_lieu, metier, notes, details_visibles, lien, .. } = form;
    let notes = notes.unwrap_or_default();
    let Propre { usuel, vie, naissance, mort } = propre;
    let (nt, nd, na, np) = morceaux(&naissance);
    let (mt, md, ma, mp) = morceaux(&mort);
    let auteur = qui.auteur().to_owned();
    let entier = [usuel.as_str(), nom.as_deref().unwrap_or("")].join(" ").trim().to_owned();

    let id = db::transaction(async |_| {
        let voisin = match &lien {
            Some(l) => Some(operations::nom_de(l.personne).await?.or_abort(404)?),
            None => None,
        };
        let resume = match (&lien, &voisin) {
            (Some(l), Some(v)) => format!("a ajouté {entier}, {} {v}", l.genre.en_mots()),
            _ => format!("a ajouté {entier}"),
        };
        let op = operations::ouvrir(qui, "ajout", &resume, None, None).await?;
        let branche = match (&branche, &lien) {
            (None, Some(l)) => db::query!("SELECT branche_id FROM personnes WHERE id = {l.personne}").scalar::<Option<i64>>().await?.flatten(),
            (b, _) => *b,
        };
        let id = db::query!(
            "INSERT INTO personnes (prenoms, usuel, nom, nom_usage, autre_nom, distinction, sexe, branche_id, vie,
                naissance_texte, naissance_date, naissance_annee, naissance_precision, naissance_lieu,
                mort_texte, mort_date, mort_annee, mort_precision, mort_lieu, metier, notes, details_visibles, ajoute_par)
             VALUES ({prenoms}, {usuel}, {nom}, {nom_usage}, {autre_nom}, {distinction}, {sexe}, {branche}, {vie},
                {nt}, ({nd}::text)::date, {na}, {np}, {naissance_lieu}, {mt}, ({md}::text)::date, {ma}, {mp}, {mort_lieu}, {metier}, {notes}, {details_visibles}, {auteur})
             RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        operations::viser(op, Some(id), None).await?;
        if let Some(l) = &lien {
            liens::relier(id, l).await?;
        }
        Ok(id)
    })
    .await?;
    Ok((id, entier))
}

pub async fn modifier(session: Session, Params(id): Params<i64>, Valid(form): Valid<Personne>) -> laravel::Result<Redirect> {
    changer(&Visiteur::exige(&session)?, id, form).await?;
    inertia::flash("message", "C’est enregistré.")?;
    Ok(Redirect::back().status(303))
}

pub async fn changer(qui: &Visiteur, id: i64, form: Personne) -> laravel::Result<()> {
    let ancien = operations::nom_de(id).await?.or_abort(404)?;
    #[derive(db::FromRow)]
    struct Etat {
        masque: bool,
    }
    let etat: Etat = db::query!(
        "SELECT NOT details_visibles AND (vie = 'vivant' OR (vie = 'inconnu' AND coalesce(naissance_annee, 0) > extract(year FROM now()) - 100)) AS masque FROM personnes WHERE id = {id}"
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    let propre = nettoyer(&form)?;
    let Personne { prenoms, nom, nom_usage, autre_nom, distinction, sexe, branche, naissance_lieu, mort_lieu, metier, notes, details_visibles, .. } = form;
    let notes = notes.unwrap_or_default();
    let Propre { usuel, vie, naissance, mort } = propre;
    let (nt, nd, na, np) = morceaux(&naissance);
    let (mt, md, ma, mp) = morceaux(&mort);
    // Le formulaire ne montre pas les détails cachés d'une personne en vie : un champ vide ne doit pas les effacer.
    let garder = etat.masque && !qui.admin();
    db::transaction(async |_| {
        operations::ouvrir(qui, "modification", &format!("a modifié la fiche de {ancien}"), Some(id), None).await?;
        db::query!(
            "UPDATE personnes SET prenoms = {prenoms}, usuel = {usuel}, nom = {nom}, nom_usage = {nom_usage}, autre_nom = {autre_nom},
                distinction = {distinction}, sexe = {sexe}, branche_id = {branche}, vie = {vie},
                naissance_texte = CASE WHEN {garder} AND {nt}::text IS NULL THEN naissance_texte ELSE {nt} END,
                naissance_date = CASE WHEN {garder} AND {nt}::text IS NULL THEN naissance_date ELSE ({nd}::text)::date END,
                naissance_annee = CASE WHEN {garder} AND {nt}::text IS NULL THEN naissance_annee ELSE {na} END,
                naissance_precision = CASE WHEN {garder} AND {nt}::text IS NULL THEN naissance_precision ELSE {np} END,
                naissance_lieu = CASE WHEN {garder} THEN coalesce({naissance_lieu}, naissance_lieu) ELSE {naissance_lieu} END,
                mort_texte = {mt}, mort_date = ({md}::text)::date, mort_annee = {ma}, mort_precision = {mp}, mort_lieu = {mort_lieu},
                metier = CASE WHEN {garder} THEN coalesce({metier}, metier) ELSE {metier} END,
                notes = CASE WHEN {garder} AND {notes}::text = '' THEN notes ELSE {notes} END,
                details_visibles = {details_visibles}, empreinte = CASE WHEN empreinte IS NULL THEN NULL ELSE 'famille' END, modifie_le = now()
             WHERE id = {id} AND supprimee_le IS NULL"
        )
        .update()
        .await?;
        Ok(())
    })
    .await
}

#[laravel::input]
#[validate(anyone)]
pub struct Portrait {
    fichier: Option<i64>,
}

pub async fn portrait(session: Session, Params(id): Params<i64>, Valid(form): Valid<Portrait>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let nom = operations::nom_de(id).await?.or_abort(404)?;
    let photo = form.fichier;
    if let Some(f) = photo {
        // Une photo déjà sur la fiche de cette personne, et rien d'autre.
        let ok = db::query!(
            "SELECT count(*) FROM fichiers f JOIN documents d ON d.id = f.document_id AND d.supprimee_le IS NULL AND NOT d.prive
             JOIN document_personne l ON l.document_id = d.id AND l.personne_id = {id} WHERE f.id = {f} AND f.supprimee_le IS NULL AND f.mime LIKE 'image/%'"
        )
        .scalar::<i64>()
        .await?;
        laravel::abort_unless(ok.unwrap_or(0) > 0, 422)?;
    }
    db::transaction(async |_| {
        operations::ouvrir(&qui, "modification", &format!("a changé la photo de {nom}"), Some(id), None).await?;
        db::query!("UPDATE personnes SET photo_id = {photo}, modifie_le = now() WHERE id = {id}").update().await?;
        Ok(())
    })
    .await?;
    Ok(Redirect::back().status(303))
}

/// La personne et ses liens sortent de l'arbre, mais rien n'est effacé : l'historique peut tout remettre.
pub async fn supprimer(session: Session, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let nom = operations::nom_de(id).await?.or_abort(404)?;
    db::transaction(async |_| {
        operations::ouvrir(&qui, "suppression", &format!("a supprimé {nom}"), Some(id), None).await?;
        db::query!("UPDATE unions SET supprimee_le = now() WHERE (a_id = {id} OR b_id = {id}) AND supprimee_le IS NULL").update().await?;
        db::query!("UPDATE filiations SET supprimee_le = now() WHERE (parent_id = {id} OR enfant_id = {id}) AND supprimee_le IS NULL").update().await?;
        db::query!("UPDATE fratries SET supprimee_le = now() WHERE (a_id = {id} OR b_id = {id}) AND supprimee_le IS NULL").update().await?;
        db::query!("UPDATE personnes SET supprimee_le = now(), modifie_le = now() WHERE id = {id}").update().await?;
        Ok(())
    })
    .await?;
    inertia::flash("message", format!("{nom} n’est plus dans l’arbre. Tu peux annuler dans l’historique."))?;
    Ok(Redirect::to("/").status(303))
}

#[laravel::input]
#[validate(anyone)]
pub struct Fusion {
    /// La fiche en double, qui disparaît.
    double: i64,
}

/// Réunit deux fiches de la même personne. Celle qu'on garde récupère les liens, les documents, les souvenirs
/// et les informations qui lui manquent. Comme le reste, ça s'annule dans l'historique.
pub async fn fusionner(session: Session, Params(id): Params<i64>, Valid(form): Valid<Fusion>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    let double = form.double;
    if double == id {
        invalid!(double => "Choisis deux fiches différentes.");
    }
    let garde = operations::nom_de(id).await?.or_abort(404)?;
    let nom = operations::nom_de(double).await?.or_abort(404)?;
    let parents = db::query!(
        "WITH RECURSIVE haut(depart, id) AS (
            SELECT enfant_id, parent_id FROM filiations WHERE supprimee_le IS NULL AND enfant_id IN ({id}, {double})
            UNION SELECT h.depart, f.parent_id FROM filiations f JOIN haut h ON f.enfant_id = h.id WHERE f.supprimee_le IS NULL)
         SELECT count(*) FROM haut WHERE (depart = {id} AND id = {double}) OR (depart = {double} AND id = {id})"
    )
    .scalar::<i64>()
    .await?;
    if parents.unwrap_or(0) > 0 {
        invalid!(double => "Impossible : l’une est l’ancêtre de l’autre.");
    }
    db::transaction(async |_| {
        operations::ouvrir(&qui, "fusion", &format!("a réuni deux fiches : {nom} et {garde}"), Some(id), None).await?;
        // Un lien que la fiche gardée a déjà est simplement retiré du double.
        db::query!("UPDATE filiations d SET supprimee_le = now() WHERE d.supprimee_le IS NULL AND d.enfant_id = {double} AND EXISTS (SELECT 1 FROM filiations g WHERE g.enfant_id = {id} AND g.parent_id = d.parent_id AND g.supprimee_le IS NULL)").update().await?;
        db::query!("UPDATE filiations d SET supprimee_le = now() WHERE d.supprimee_le IS NULL AND d.parent_id = {double} AND EXISTS (SELECT 1 FROM filiations g WHERE g.parent_id = {id} AND g.enfant_id = d.enfant_id AND g.supprimee_le IS NULL)").update().await?;
        db::query!("UPDATE filiations SET enfant_id = {id} WHERE enfant_id = {double} AND supprimee_le IS NULL").update().await?;
        db::query!("UPDATE filiations SET parent_id = {id} WHERE parent_id = {double} AND supprimee_le IS NULL").update().await?;
        db::query!(
            "UPDATE unions d SET supprimee_le = now() WHERE d.supprimee_le IS NULL AND {double} IN (d.a_id, d.b_id) AND ({id} IN (d.a_id, d.b_id) OR EXISTS (
                SELECT 1 FROM unions g WHERE g.supprimee_le IS NULL AND {id} IN (g.a_id, g.b_id)
                  AND (CASE WHEN g.a_id = {id} THEN g.b_id ELSE g.a_id END) = (CASE WHEN d.a_id = {double} THEN d.b_id ELSE d.a_id END)))"
        )
        .update()
        .await?;
        db::query!("UPDATE unions SET a_id = {id} WHERE a_id = {double} AND supprimee_le IS NULL").update().await?;
        db::query!("UPDATE unions SET b_id = {id} WHERE b_id = {double} AND supprimee_le IS NULL").update().await?;
        db::query!(
            "UPDATE fratries d SET supprimee_le = now() WHERE d.supprimee_le IS NULL AND {double} IN (d.a_id, d.b_id) AND ({id} IN (d.a_id, d.b_id) OR EXISTS (
                SELECT 1 FROM fratries g WHERE g.supprimee_le IS NULL AND {id} IN (g.a_id, g.b_id)
                  AND (CASE WHEN g.a_id = {id} THEN g.b_id ELSE g.a_id END) = (CASE WHEN d.a_id = {double} THEN d.b_id ELSE d.a_id END)))"
        )
        .update()
        .await?;
        db::query!("UPDATE fratries SET a_id = {id} WHERE a_id = {double} AND supprimee_le IS NULL").update().await?;
        db::query!("UPDATE fratries SET b_id = {id} WHERE b_id = {double} AND supprimee_le IS NULL").update().await?;
        db::query!("DELETE FROM document_personne d WHERE d.personne_id = {double} AND EXISTS (SELECT 1 FROM document_personne g WHERE g.personne_id = {id} AND g.document_id = d.document_id)").delete().await?;
        db::query!("UPDATE document_personne SET personne_id = {id} WHERE personne_id = {double}").update().await?;
        db::query!("UPDATE souvenirs SET personne_id = {id} WHERE personne_id = {double}").update().await?;
        db::query!(
            "UPDATE personnes g SET
                prenoms = CASE WHEN length(d.prenoms) > length(g.prenoms) THEN d.prenoms ELSE g.prenoms END,
                nom = coalesce(g.nom, d.nom), nom_usage = coalesce(g.nom_usage, d.nom_usage), autre_nom = coalesce(g.autre_nom, d.autre_nom),
                sexe = coalesce(g.sexe, d.sexe), branche_id = coalesce(g.branche_id, d.branche_id), vie = CASE WHEN g.vie = 'inconnu' THEN d.vie ELSE g.vie END,
                naissance_texte = coalesce(g.naissance_texte, d.naissance_texte), naissance_lieu = coalesce(g.naissance_lieu, d.naissance_lieu),
                naissance_date = CASE WHEN g.naissance_texte IS NULL THEN d.naissance_date ELSE g.naissance_date END,
                naissance_annee = CASE WHEN g.naissance_texte IS NULL THEN d.naissance_annee ELSE g.naissance_annee END,
                naissance_precision = CASE WHEN g.naissance_texte IS NULL THEN d.naissance_precision ELSE g.naissance_precision END,
                mort_texte = coalesce(g.mort_texte, d.mort_texte), mort_lieu = coalesce(g.mort_lieu, d.mort_lieu),
                mort_date = CASE WHEN g.mort_texte IS NULL THEN d.mort_date ELSE g.mort_date END,
                mort_annee = CASE WHEN g.mort_texte IS NULL THEN d.mort_annee ELSE g.mort_annee END,
                mort_precision = CASE WHEN g.mort_texte IS NULL THEN d.mort_precision ELSE g.mort_precision END,
                metier = coalesce(g.metier, d.metier), photo_id = coalesce(g.photo_id, d.photo_id),
                notes = CASE WHEN d.notes = '' OR d.notes = g.notes THEN g.notes WHEN g.notes = '' THEN d.notes ELSE g.notes || E'\\n\\n' || d.notes END,
                empreinte = CASE WHEN g.empreinte IS NULL THEN NULL ELSE 'famille' END, modifie_le = now()
             FROM personnes d WHERE g.id = {id} AND d.id = {double}"
        )
        .update()
        .await?;
        db::query!("UPDATE personnes SET supprimee_le = now(), modifie_le = now() WHERE id = {double}").update().await?;
        Ok(())
    })
    .await?;
    inertia::flash("message", "Les deux fiches n’en font plus qu’une.")?;
    Ok(Redirect::to(format!("/?de={id}&fiche={id}")).status(303))
}
