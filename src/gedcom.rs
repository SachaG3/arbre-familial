//! L'export au format GEDCOM 5.5.1.

use std::collections::BTreeMap;
use std::fmt::Write;

use serde_json::Value;

const MOIS: [&str; 12] = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

fn date(e: &Value) -> Option<String> {
    if let Some(d) = e["date"].as_str() {
        let m: Vec<&str> = d.split('-').collect();
        let mois = m.get(1)?.parse::<usize>().ok()?;
        return Some(format!("{} {} {}", m.get(2)?.trim_start_matches('0'), MOIS.get(mois.checked_sub(1)?)?, m[0]));
    }
    let annee = e["annee"].as_i64()?;
    Some(match e["precision"].as_str() {
        Some("vers" | "entre") => format!("ABT {annee}"),
        Some("avant") => format!("BEF {annee}"),
        Some("apres") => format!("AFT {annee}"),
        _ => annee.to_string(),
    })
}

fn ligne(sortie: &mut String, niveau: u8, etiquette: &str, valeur: &str) {
    let propre = valeur.replace(['\r', '\n'], " ").replace('@', "@@");
    let _ = writeln!(sortie, "{niveau} {etiquette} {propre}");
}

fn evenement(sortie: &mut String, etiquette: &str, e: &Value) {
    if e.is_null() {
        return;
    }
    let _ = writeln!(sortie, "1 {etiquette}");
    if let Some(d) = date(e) {
        ligne(sortie, 2, "DATE", &d);
    }
    if let Some(l) = e["lieu"].as_str() {
        ligne(sortie, 2, "PLAC", l);
    }
}

pub fn ecrire(arbre: &Value) -> String {
    let vide = Vec::new();
    let liste = |cle: &str| arbre[cle].as_array().unwrap_or(&vide).clone();
    let mut sortie = String::from("0 HEAD\n1 SOUR ArbreFamilial\n1 GEDC\n2 VERS 5.5.1\n2 FORM LINEAGE-LINKED\n1 CHAR UTF-8\n1 LANG French\n1 SUBM @S1@\n0 @S1@ SUBM\n1 NAME Famille\n");

    // Une famille par groupe de parents : le couple d'abord, puis les enfants qui ont ces deux parents.
    #[derive(Default)]
    struct Famille {
        enfants: Vec<i64>,
        union: Option<Value>,
    }
    let mut parents: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
    for f in liste("filiations") {
        if let (Some(p), Some(e)) = (f["parent"].as_i64(), f["enfant"].as_i64()) {
            parents.entry(e).or_default().push(p);
        }
    }
    let mut familles: BTreeMap<Vec<i64>, Famille> = BTreeMap::new();
    for u in liste("unions") {
        let (Some(a), Some(b)) = (u["a"].as_i64(), u["b"].as_i64()) else { continue };
        familles.entry(vec![a.min(b), a.max(b)]).or_default().union = Some(u);
    }
    for (enfant, mut p) in parents {
        p.sort_unstable();
        p.truncate(2);
        familles.entry(p).or_default().enfants.push(enfant);
    }
    let numeros: Vec<(usize, &Vec<i64>, &Famille)> = familles.iter().enumerate().map(|(i, (p, f))| (i + 1, p, f)).collect();

    let sexes: BTreeMap<i64, String> = liste("personnes").iter().filter_map(|p| Some((p["id"].as_i64()?, p["sexe"].as_str().unwrap_or("U").to_owned()))).collect();
    for p in liste("personnes") {
        let Some(id) = p["id"].as_i64() else { continue };
        let _ = writeln!(sortie, "0 @I{id}@ INDI");
        let (prenoms, nom) = (p["prenoms"].as_str().unwrap_or(""), p["nom"].as_str().unwrap_or(""));
        ligne(&mut sortie, 1, "NAME", &format!("{prenoms} /{nom}/"));
        if let Some(u) = p["usuel"].as_str() {
            ligne(&mut sortie, 2, "NICK", u);
        }
        ligne(&mut sortie, 1, "SEX", p["sexe"].as_str().unwrap_or("U"));
        evenement(&mut sortie, "BIRT", &p["naissance"]);
        if !p["mort"].is_null() && p["mort"]["precision"].as_str() != Some("apres") {
            evenement(&mut sortie, "DEAT", &p["mort"]);
        } else if p["vie"].as_str() == Some("mort") {
            sortie.push_str("1 DEAT Y\n");
        }
        if let Some(m) = p["metier"].as_str() {
            ligne(&mut sortie, 1, "OCCU", m);
        }
        for (n, membres, famille) in &numeros {
            if membres.contains(&id) {
                let _ = writeln!(sortie, "1 FAMS @F{n}@");
            }
            if famille.enfants.contains(&id) {
                let _ = writeln!(sortie, "1 FAMC @F{n}@");
            }
        }
    }
    for (n, membres, famille) in &numeros {
        let _ = writeln!(sortie, "0 @F{n}@ FAM");
        let mut places = [None, None];
        for m in *membres {
            let place = usize::from(sexes.get(m).map(String::as_str) == Some("F"));
            let place = if places[place].is_some() { 1 - place } else { place };
            places[place] = Some(*m);
        }
        for (etiquette, m) in ["HUSB", "WIFE"].iter().zip(places) {
            if let Some(m) = m {
                let _ = writeln!(sortie, "1 {etiquette} @I{m}@");
            }
        }
        for e in &famille.enfants {
            let _ = writeln!(sortie, "1 CHIL @I{e}@");
        }
        if let Some(u) = &famille.union
            && u["type"].as_str() == Some("mariage")
        {
            evenement(&mut sortie, "MARR", u);
        }
    }
    sortie.push_str("0 TRLR\n");
    sortie
}
