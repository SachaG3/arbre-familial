//! L'import d'un arbre complet depuis un dossier : `arbre.json` et ses `documents/`.
//!
//! On peut le relancer sans créer de doublons. Ce que la famille a corrigé sur le site est gardé.

use std::collections::HashMap;
use std::path::Path;

use laravel::db;
use serde::Deserialize;
use serde_json::Value;

use crate::acces;
use crate::fichiers::{self, Fichier};

#[derive(Deserialize)]
pub struct Arbre {
    format: String,
    titre: Option<String>,
    depart: Option<String>,
    #[serde(default)]
    branches: Vec<Branche>,
    personnes: Vec<Value>,
    #[serde(default)]
    unions: Vec<Value>,
    #[serde(default)]
    filiations: Vec<Value>,
    #[serde(default)]
    fratries: Vec<Value>,
    #[serde(default)]
    documents: Vec<Value>,
    /// La place de chacun sur l'arbre papier : sa colonne et sa hauteur.
    #[serde(default)]
    papier: HashMap<String, (i32, i32)>,
}

#[derive(Deserialize)]
struct Branche {
    cle: String,
    nom: String,
    #[serde(default)]
    description: String,
}

#[derive(Default, Debug)]
pub struct Bilan {
    pub ajoutees: usize,
    pub mises_a_jour: usize,
    pub inchangees: usize,
    pub gardees: usize,
    pub documents: usize,
    pub images: usize,
    pub soucis: Vec<String>,
}

/// Une empreinte stable d'un enregistrement (FNV-1a) : elle dit s'il a changé depuis le dernier import.
fn empreinte(v: &Value) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for o in v.to_string().bytes() {
        h = (h ^ u64::from(o)).wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

fn t(v: &Value, cle: &str) -> Option<String> {
    v[cle].as_str().map(str::to_owned).filter(|s| !s.is_empty())
}

struct Quand {
    texte: Option<String>,
    date: Option<String>,
    annee: Option<i32>,
    precision: Option<String>,
}

fn quand(v: &Value) -> Quand {
    Quand { texte: t(v, "texte"), date: t(v, "date"), annee: v["annee"].as_i64().map(|a| a as i32), precision: t(v, "precision") }
}

#[derive(db::FromRow)]
struct Deja {
    id: i64,
    empreinte: Option<String>,
    supprimee: bool,
}

enum Sort {
    Nouveau,
    Changer(i64),
    Laisser(i64),
}

impl Bilan {
    fn trier(&mut self, deja: Option<Deja>, neuve: &str) -> Sort {
        match deja {
            None => {
                self.ajoutees += 1;
                Sort::Nouveau
            }
            Some(d) if d.empreinte.as_deref() == Some(neuve) => {
                self.inchangees += 1;
                Sort::Laisser(d.id)
            }
            Some(d) if d.supprimee || d.empreinte.is_none() || d.empreinte.as_deref() == Some("famille") => {
                self.gardees += 1;
                Sort::Laisser(d.id)
            }
            Some(d) => {
                self.mises_a_jour += 1;
                Sort::Changer(d.id)
            }
        }
    }
}

async fn personnes(liste: &[Value], branches: &HashMap<String, i64>, b: &mut Bilan) -> laravel::Result<HashMap<String, i64>> {
    let mut ids = HashMap::new();
    for p in liste {
        let Some(cle) = t(p, "cle") else {
            b.soucis.push("Une personne sans clé a été sautée.".into());
            continue;
        };
        let e = empreinte(p);
        let deja: Option<Deja> =
            db::query!("SELECT id, empreinte, supprimee_le IS NOT NULL AS supprimee FROM personnes WHERE cle = {cle}").select_one_as().await?;
        let sort = b.trier(deja, &e);
        if let Sort::Laisser(id) = sort {
            ids.insert(cle, id);
            continue;
        }
        let prenoms = t(p, "prenoms").unwrap_or_else(|| "?".into());
        let usuel = t(p, "usuel").unwrap_or_else(|| prenoms.clone());
        let (nom, nom_usage, autre_nom, distinction, sexe) = (t(p, "nom"), t(p, "nom_usage"), t(p, "autre_nom"), t(p, "distinction"), t(p, "sexe"));
        let branche = t(p, "branche").and_then(|c| branches.get(&c).copied());
        let vie = t(p, "vie").unwrap_or_else(|| "inconnu".into());
        let (n, m) = (quand(&p["naissance"]), quand(&p["mort"]));
        let (nl, ml, metier, notes) = (t(p, "naissance_lieu"), t(p, "mort_lieu"), t(p, "metier"), t(p, "notes").unwrap_or_default());
        let id = match sort {
            Sort::Changer(id) => id,
            _ => db::query!("INSERT INTO personnes (cle, prenoms, usuel) VALUES ({cle}, {prenoms}, {usuel}) RETURNING id").insert_returning_id().await?.unwrap_or_default(),
        };
        db::query!(
            "UPDATE personnes SET prenoms = {prenoms}, usuel = {usuel}, nom = {nom}, nom_usage = {nom_usage}, autre_nom = {autre_nom}, distinction = {distinction},
                sexe = {sexe}, branche_id = {branche}, vie = {vie},
                naissance_texte = {n.texte}, naissance_date = ({n.date}::text)::date, naissance_annee = {n.annee}, naissance_precision = {n.precision}, naissance_lieu = {nl},
                mort_texte = {m.texte}, mort_date = ({m.date}::text)::date, mort_annee = {m.annee}, mort_precision = {m.precision}, mort_lieu = {ml},
                metier = {metier}, notes = {notes}, empreinte = {e}, modifie_le = now() WHERE id = {id}"
        )
        .update()
        .await?;
        ids.insert(cle, id);
    }
    Ok(ids)
}

fn paire(v: &Value, a: &str, b: &str, ids: &HashMap<String, i64>) -> Option<(i64, i64)> {
    Some((*ids.get(v[a].as_str()?)?, *ids.get(v[b].as_str()?)?))
}

async fn liens(arbre: &Arbre, ids: &HashMap<String, i64>, b: &mut Bilan) -> laravel::Result<()> {
    for u in &arbre.unions {
        let Some((x, y)) = paire(u, "a", "b", ids) else {
            b.soucis.push(format!("Couple sauté, personne introuvable : {u}"));
            continue;
        };
        let e = empreinte(u);
        let deja: Option<Deja> = db::query!(
            "SELECT id, empreinte, supprimee_le IS NOT NULL AS supprimee FROM unions WHERE (a_id = {x} AND b_id = {y}) OR (a_id = {y} AND b_id = {x}) ORDER BY supprimee_le NULLS FIRST LIMIT 1"
        )
        .select_one_as()
        .await?;
        let sort = b.trier(deja, &e);
        let id = match sort {
            Sort::Laisser(_) => continue,
            Sort::Changer(id) => id,
            Sort::Nouveau => db::query!("INSERT INTO unions (a_id, b_id) VALUES ({x}, {y}) RETURNING id").insert_returning_id().await?.unwrap_or_default(),
        };
        let (genre, q, lieu, fin, fin_type) = (t(u, "type").unwrap_or_else(|| "couple".into()), quand(&u["date"]), t(u, "lieu"), t(u, "fin"), t(u, "fin_type"));
        db::query!(
            "UPDATE unions SET type = {genre}, date_texte = {q.texte}, date_date = ({q.date}::text)::date, date_annee = {q.annee}, date_precision = {q.precision},
                lieu = {lieu}, fin_texte = {fin}, fin_type = {fin_type}, empreinte = {e} WHERE id = {id}"
        )
        .update()
        .await?;
    }
    for f in &arbre.filiations {
        let Some((x, y)) = paire(f, "parent", "enfant", ids) else {
            b.soucis.push(format!("Lien sauté, personne introuvable : {f}"));
            continue;
        };
        let e = empreinte(f);
        let deja: Option<Deja> = db::query!(
            "SELECT id, empreinte, supprimee_le IS NOT NULL AS supprimee FROM filiations WHERE parent_id = {x} AND enfant_id = {y} ORDER BY supprimee_le NULLS FIRST LIMIT 1"
        )
        .select_one_as()
        .await?;
        let sort = b.trier(deja, &e);
        let id = match sort {
            Sort::Laisser(_) => continue,
            Sort::Changer(id) => id,
            Sort::Nouveau => {
                db::query!("INSERT INTO filiations (parent_id, enfant_id) VALUES ({x}, {y}) RETURNING id").insert_returning_id().await?.unwrap_or_default()
            }
        };
        let (certitude, note) = (t(f, "certitude").unwrap_or_else(|| "sure".into()), t(f, "note"));
        db::query!("UPDATE filiations SET certitude = {certitude}, note = {note}, empreinte = {e} WHERE id = {id}").update().await?;
    }
    for f in &arbre.fratries {
        let Some((x, y)) = paire(f, "a", "b", ids) else { continue };
        let e = empreinte(f);
        let deja: Option<Deja> = db::query!(
            "SELECT id, empreinte, supprimee_le IS NOT NULL AS supprimee FROM fratries WHERE (a_id = {x} AND b_id = {y}) OR (a_id = {y} AND b_id = {x}) ORDER BY supprimee_le NULLS FIRST LIMIT 1"
        )
        .select_one_as()
        .await?;
        if matches!(b.trier(deja, &e), Sort::Nouveau) {
            db::query!("INSERT INTO fratries (a_id, b_id, empreinte) VALUES ({x}, {y}, {e})").insert().await?;
        }
    }
    Ok(())
}

async fn documents(liste: &[Value], branches: &HashMap<String, i64>, ids: &HashMap<String, i64>, b: &mut Bilan) -> laravel::Result<Vec<(i64, Value)>> {
    let mut ranges = Vec::new();
    for d in liste {
        let Some(cle) = t(d, "cle") else { continue };
        let e = empreinte(d);
        let deja: Option<Deja> =
            db::query!("SELECT id, empreinte, supprimee_le IS NOT NULL AS supprimee FROM documents WHERE cle = {cle}").select_one_as().await?;
        let supprime = deja.as_ref().is_some_and(|d| d.supprimee);
        let titre = t(d, "titre").unwrap_or_else(|| "Document".into());
        let sort = b.trier(deja, &e);
        let id = match sort {
            Sort::Laisser(id) => {
                if !supprime {
                    ranges.push((id, d.clone()));
                }
                continue;
            }
            Sort::Changer(id) => id,
            Sort::Nouveau => {
                b.documents += 1;
                db::query!("INSERT INTO documents (cle, titre) VALUES ({cle}, {titre}) RETURNING id").insert_returning_id().await?.unwrap_or_default()
            }
        };
        let numero = d["numero"].as_i64().map(|n| n as i32);
        let (sous_titre, genre, description) = (t(d, "sous_titre"), t(d, "type").unwrap_or_else(|| "autre".into()), t(d, "description").unwrap_or_default());
        let (source, url, note) = (t(d, "source"), t(d, "url"), t(d, "note_image"));
        let branche = t(d, "branche").and_then(|c| branches.get(&c).copied());
        let prive = d["prive"].as_bool().unwrap_or(false);
        db::query!(
            "UPDATE documents SET numero = {numero}, titre = {titre}, sous_titre = {sous_titre}, type = {genre}, description = {description}, source = {source},
                url = {url}, note_image = {note}, branche_id = {branche}, prive = {prive}, empreinte = {e}, modifie_le = now() WHERE id = {id}"
        )
        .update()
        .await?;
        for p in d["personnes"].as_array().into_iter().flatten() {
            if let Some(personne) = p.as_str().and_then(|c| ids.get(c)).copied() {
                db::query!("INSERT INTO document_personne (document_id, personne_id) VALUES ({id}, {personne}) ON CONFLICT DO NOTHING").statement().await?;
            }
        }
        ranges.push((id, d.clone()));
    }
    Ok(ranges)
}

/// Importe tout le dossier. `avance` reçoit une ligne à chaque étape.
pub async fn importer(dossier: &Path, mut avance: impl FnMut(String)) -> laravel::Result<Bilan> {
    let texte = tokio::fs::read_to_string(dossier.join("arbre.json")).await?;
    let arbre: Arbre = serde_json::from_str(&texte)?;
    if arbre.format != "arbre-familial" {
        return Err(laravel::Error::msg("Ce fichier n’est pas un arbre de ce site."));
    }
    let mut b = Bilan::default();

    let ranges = db::transaction(async |_| {
        let mut branches = HashMap::new();
        for (position, br) in arbre.branches.iter().enumerate() {
            let position = position as i32;
            let id = db::query!(
                "INSERT INTO branches (cle, nom, description, position) VALUES ({br.cle}, {br.nom}, {br.description}, {position})
                 ON CONFLICT (cle) DO UPDATE SET nom = excluded.nom, description = excluded.description, position = excluded.position RETURNING id"
            )
            .insert_returning_id()
            .await?;
            branches.insert(br.cle.clone(), id.unwrap_or_default());
        }
        let ids = personnes(&arbre.personnes, &branches, &mut b).await?;
        liens(&arbre, &ids, &mut b).await?;
        for (cle, (colonne, hauteur)) in &arbre.papier {
            let Some(id) = ids.get(cle) else { continue };
            db::query!(
                "INSERT INTO papier (personne_id, colonne, hauteur) VALUES ({id}, {colonne}, {hauteur})
                 ON CONFLICT (personne_id) DO UPDATE SET colonne = excluded.colonne, hauteur = excluded.hauteur"
            )
            .statement()
            .await?;
        }
        documents(&arbre.documents, &branches, &ids, &mut b).await
    })
    .await?;
    avance(format!("{} personnes et leurs liens sont en place.", arbre.personnes.len()));

    // Les images ensuite, une par une : si l'import s'arrête ici, le relancer reprend où il en était.
    let total: usize = ranges.iter().map(|(_, d)| d["fichiers"].as_array().map_or(0, Vec::len)).sum();
    let mut vues = 0;
    for (document, d) in &ranges {
        for (position, f) in d["fichiers"].as_array().into_iter().flatten().enumerate() {
            vues += 1;
            let Some(nom) = f["fichier"].as_str() else { continue };
            if nom.contains("..") || nom.starts_with('/') {
                b.soucis.push(format!("Chemin refusé : {nom}"));
                continue;
            }
            let deja = db::query!("SELECT count(*) FROM fichiers WHERE document_id = {document} AND nom = {nom}").scalar::<i64>().await?;
            if deja.unwrap_or(0) > 0 {
                continue;
            }
            let octets = match tokio::fs::read(dossier.join(nom)).await {
                Ok(o) => o,
                Err(_) => {
                    b.soucis.push(format!("Fichier introuvable : {nom}"));
                    continue;
                }
            };
            let legende = f["legende"].as_str();
            match fichiers::ranger(octets, Fichier { document: Some(*document), nom, legende, position: position as i32 }).await? {
                Ok(_) => b.images += 1,
                Err(m) => b.soucis.push(format!("{nom} : {m}")),
            }
            if vues % 20 == 0 {
                avance(format!("{vues} images sur {total}…"));
            }
        }
    }

    if let Some(titre) = &arbre.titre
        && acces::reglage("titre").await?.is_none()
    {
        acces::regler("titre", titre).await?;
    }
    if let Some(depart) = &arbre.depart
        && acces::reglage("depart").await?.is_none()
    {
        acces::regler("depart", depart).await?;
    }
    if b.ajoutees + b.mises_a_jour + b.images > 0 {
        let resume = format!("a importé {} personnes et {} documents", arbre.personnes.len(), arbre.documents.len());
        db::query!("INSERT INTO operations (auteur, admin, genre, resume) VALUES ('Import', true, 'import', {resume})").insert().await?;
    }
    Ok(b)
}
