use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, inertia};
use serde::{Deserialize, Serialize};

use crate::acces::Visiteur;
use crate::{dates, operations};

/// Ce que la nouvelle personne est pour celle qui est déjà dans l'arbre.
#[derive(Clone, Copy, Debug, Deserialize, Serialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Genre {
    Parent,
    Enfant,
    Conjoint,
    Fratrie,
}

impl Genre {
    pub fn en_mots(self) -> &'static str {
        match self {
            Self::Parent => "parent de",
            Self::Enfant => "enfant de",
            Self::Conjoint => "en couple avec",
            Self::Fratrie => "frère ou sœur de",
        }
    }
}

#[laravel::input]
#[validate(anyone)]
pub struct Lien {
    pub genre: Genre,
    /// La personne déjà dans l'arbre.
    pub personne: i64,
    /// Pour un enfant : l'autre parent, s'il est connu.
    pub autre_parent: Option<i64>,
    #[serde(default)]
    pub doute: bool,
    #[serde(default)]
    pub adoption: bool,
    #[serde(default)]
    pub marie: bool,
    /// Pour relier deux personnes qui sont déjà dans l'arbre.
    pub avec: Option<i64>,
}

async fn filiation(parent: i64, enfant: i64, doute: bool, adoption: bool) -> laravel::Result<()> {
    let certitude = if doute { "a_confirmer" } else { "sure" };
    let genre = if adoption { "adoption" } else { "naissance" };
    // Personne ne peut être son propre ancêtre.
    let boucle = db::query!(
        "WITH RECURSIVE haut(id) AS (SELECT {parent}::bigint UNION SELECT f.parent_id FROM filiations f JOIN haut h ON f.enfant_id = h.id WHERE f.supprimee_le IS NULL)
         SELECT count(*) FROM haut WHERE id = {enfant}"
    )
    .scalar::<i64>()
    .await?;
    if boucle.unwrap_or(0) > 0 {
        invalid!(lien => "Impossible : cette personne serait son propre ancêtre.");
    }
    let parents = db::query!("SELECT count(*) FROM filiations WHERE enfant_id = {enfant} AND parent_id <> {parent} AND genre = 'naissance' AND supprimee_le IS NULL")
        .scalar::<i64>()
        .await?;
    if !adoption && parents.unwrap_or(0) >= 2 {
        invalid!(lien => "Cette personne a déjà deux parents dans l’arbre.");
    }
    db::query!(
        "INSERT INTO filiations (parent_id, enfant_id, certitude, genre) VALUES ({parent}, {enfant}, {certitude}, {genre})
         ON CONFLICT (parent_id, enfant_id) WHERE supprimee_le IS NULL DO UPDATE SET certitude = excluded.certitude, genre = excluded.genre"
    )
    .statement()
    .await?;
    Ok(())
}

async fn couple(a: i64, b: i64, marie: bool) -> laravel::Result<()> {
    let genre = if marie { "mariage" } else { "couple" };
    db::query!("INSERT INTO unions (a_id, b_id, type) VALUES ({a}, {b}, {genre}) ON CONFLICT DO NOTHING").statement().await?;
    Ok(())
}

/// Relie la personne `id` à une personne déjà dans l'arbre.
pub async fn relier(id: i64, l: &Lien) -> laravel::Result<()> {
    if id == l.personne || l.autre_parent == Some(id) {
        invalid!(lien => "Choisis deux personnes différentes.");
    }
    operations::nom_de(l.personne).await?.or_abort(404)?;
    match l.genre {
        Genre::Enfant => {
            filiation(l.personne, id, l.doute, l.adoption).await?;
            if let Some(autre) = l.autre_parent {
                operations::nom_de(autre).await?.or_abort(404)?;
                filiation(autre, id, l.doute, l.adoption).await?;
            }
        }
        Genre::Parent => {
            // Le deuxième parent forme un couple avec le premier.
            let autre = db::query!("SELECT parent_id FROM filiations WHERE enfant_id = {l.personne} AND genre = 'naissance' AND supprimee_le IS NULL LIMIT 1")
                .scalar::<i64>()
                .await?;
            filiation(id, l.personne, l.doute, l.adoption).await?;
            if let Some(autre) = autre.filter(|a| *a != id && !l.adoption) {
                couple(autre, id, false).await?;
            }
        }
        Genre::Conjoint => couple(l.personne, id, l.marie).await?,
        Genre::Fratrie => {
            #[derive(db::FromRow)]
            struct Parent {
                id: i64,
                doute: bool,
            }
            let parents: Vec<Parent> = db::query!(
                "SELECT parent_id AS id, certitude = 'a_confirmer' AS doute FROM filiations WHERE enfant_id = {l.personne} AND genre = 'naissance' AND supprimee_le IS NULL"
            )
            .select_as()
            .await?;
            if parents.is_empty() {
                let (a, certitude) = (l.personne, if l.doute { "a_confirmer" } else { "sure" });
                db::query!("INSERT INTO fratries (a_id, b_id, certitude) VALUES ({a}, {id}, {certitude}) ON CONFLICT DO NOTHING").statement().await?;
            }
            for p in parents {
                filiation(p.id, id, l.doute || p.doute, false).await?;
            }
        }
    }
    Ok(())
}

/// Relie deux personnes qui sont déjà dans l'arbre.
pub async fn ajouter(session: Session, Valid(form): Valid<Lien>) -> laravel::Result<Redirect> {
    lier(&Visiteur::exige(&session)?, &form).await?;
    inertia::flash("message", "Le lien est ajouté.")?;
    Ok(Redirect::back().status(303))
}

pub async fn lier(qui: &Visiteur, form: &Lien) -> laravel::Result<()> {
    let Some(avec) = form.avec else { invalid!(lien => "Choisis une personne.") };
    let nom = operations::nom_de(avec).await?.or_abort(404)?;
    let voisin = operations::nom_de(form.personne).await?.or_abort(404)?;
    db::transaction(async |_| {
        operations::ouvrir(qui, "lien", &format!("a relié {nom}, {} {voisin}", form.genre.en_mots()), Some(form.personne), None).await?;
        relier(avec, form).await
    })
    .await
}

#[laravel::input]
#[validate(anyone)]
pub struct Couple {
    #[validate(required, one_of(["mariage", "couple"]).message("Choisis dans la liste."))]
    r#type: String,
    #[validate(max_length(80).message("C’est trop long."))]
    date: Option<String>,
    #[validate(max_length(160).message("C’est trop long."))]
    lieu: Option<String>,
    #[validate(max_length(80).message("C’est trop long."))]
    fin: Option<String>,
    #[validate(one_of(["divorce", "separation"]).message("Choisis dans la liste."))]
    fin_type: Option<String>,
}

pub async fn modifier_union(session: Session, Params(id): Params<i64>, Valid(form): Valid<Couple>) -> laravel::Result<Redirect> {
    changer_union(&Visiteur::exige(&session)?, id, form).await?;
    inertia::flash("message", "C’est enregistré.")?;
    Ok(Redirect::back().status(303))
}

pub async fn changer_union(qui: &Visiteur, id: i64, form: Couple) -> laravel::Result<()> {
    let quand = match dates::lire(form.date.as_deref().unwrap_or("")) {
        Ok(d) => d,
        Err(m) => invalid!(date => m),
    };
    let noms = db::query!(
        "SELECT concat_ws(' ', a.usuel, a.nom) || ' et ' || concat_ws(' ', b.usuel, b.nom) FROM unions u JOIN personnes a ON a.id = u.a_id JOIN personnes b ON b.id = u.b_id WHERE u.id = {id} AND u.supprimee_le IS NULL"
    )
    .scalar::<String>()
    .await?
    .or_abort(404)?;
    let personne = db::query!("SELECT a_id FROM unions WHERE id = {id}").scalar::<i64>().await?;
    let Couple { r#type: genre, lieu, fin, fin_type, .. } = form;
    let fin_type = if fin.is_some() && fin_type.is_none() { Some("separation".to_owned()) } else { fin_type };
    let (t, d, a, p) = quand.map_or((None, None, None, None), |q| (Some(q.texte), q.date, q.annee, Some(q.precision.to_owned())));
    db::transaction(async |_| {
        operations::ouvrir(qui, "modification", &format!("a modifié le couple {noms}"), personne, None).await?;
        db::query!(
            "UPDATE unions SET type = {genre}, date_texte = {t}, date_date = ({d}::text)::date, date_annee = {a}, date_precision = {p}, lieu = {lieu},
                fin_texte = {fin}, fin_type = {fin_type}, empreinte = CASE WHEN empreinte IS NULL THEN NULL ELSE 'famille' END WHERE id = {id}"
        )
        .update()
        .await?;
        Ok(())
    })
    .await
}

#[laravel::input]
#[validate(anyone)]
pub struct Certitude {
    doute: bool,
}

/// « À confirmer » devient sûr, ou l'inverse.
pub async fn certitude(session: Session, Params(id): Params<i64>, Valid(form): Valid<Certitude>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    #[derive(db::FromRow)]
    struct F {
        enfant: i64,
        parent: String,
        nom: String,
    }
    let f: F = db::query!(
        "SELECT f.enfant_id AS enfant, concat_ws(' ', a.usuel, a.nom) AS parent, concat_ws(' ', b.usuel, b.nom) AS nom
         FROM filiations f JOIN personnes a ON a.id = f.parent_id JOIN personnes b ON b.id = f.enfant_id WHERE f.id = {id} AND f.supprimee_le IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    let certitude = if form.doute { "a_confirmer" } else { "sure" };
    let etat = if form.doute { "à confirmer" } else { "sûr" };
    db::transaction(async |_| {
        operations::ouvrir(&qui, "modification", &format!("a noté comme {etat} le lien entre {} et {}", f.parent, f.nom), Some(f.enfant), None).await?;
        db::query!("UPDATE filiations SET certitude = {certitude}, empreinte = CASE WHEN empreinte IS NULL THEN NULL ELSE 'famille' END WHERE id = {id}").update().await?;
        Ok(())
    })
    .await?;
    Ok(Redirect::back().status(303))
}

/// Réservé à l'administrateur.
pub async fn supprimer(session: Session, Params((genre, id)): Params<(String, i64)>) -> laravel::Result<Redirect> {
    let qui = Visiteur::exige(&session)?;
    macro_rules! lire {
        ($table:literal, $a:literal, $b:literal) => {
            concat!(
                "SELECT l.", $a, " AS personne, concat_ws(' ', a.usuel, a.nom) || ' et ' || concat_ws(' ', b.usuel, b.nom) AS noms FROM ", $table,
                " l JOIN personnes a ON a.id = l.", $a, " JOIN personnes b ON b.id = l.", $b, " WHERE l.id = $1 AND l.supprimee_le IS NULL"
            )
        };
    }
    let (lire, retirer) = match genre.as_str() {
        "union" => (lire!("unions", "a_id", "b_id"), "UPDATE unions SET supprimee_le = now() WHERE id = $1"),
        "filiation" => (lire!("filiations", "parent_id", "enfant_id"), "UPDATE filiations SET supprimee_le = now() WHERE id = $1"),
        "fratrie" => (lire!("fratries", "a_id", "b_id"), "UPDATE fratries SET supprimee_le = now() WHERE id = $1"),
        _ => laravel::abort!(404),
    };
    #[derive(db::FromRow)]
    struct L {
        personne: i64,
        noms: String,
    }
    let l: L = db::default_connection()?.query(lire).bind(id).select_one_as().await?.or_abort(404)?;
    db::transaction(async |_| {
        operations::ouvrir(&qui, "suppression", &format!("a retiré le lien entre {}", l.noms), Some(l.personne), None).await?;
        db::default_connection()?.query(retirer).bind(id).update().await?;
        Ok(())
    })
    .await?;
    inertia::flash("message", "Le lien est retiré. Tu peux annuler dans l’historique.")?;
    Ok(Redirect::back().status(303))
}
