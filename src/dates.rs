//! Les dates d'un arbre sont rarement complètes. On garde toujours le texte écrit par la famille
//! (« vers 1850 », « après mars 1878 »), et on en tire ce qu'on peut pour trier et filtrer.

use serde::Serialize;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Quand {
    pub texte: String,
    /// `AAAA-MM-JJ`, seulement quand le jour est connu.
    pub date: Option<String>,
    pub annee: Option<i32>,
    /// `exacte`, `vers`, `avant`, `apres` ou `entre`.
    pub precision: &'static str,
}

const MOIS: [&str; 12] = [
    "janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

fn mois(mot: &str) -> Option<u32> {
    let mot = crate::acces::sans_accents(&mot.to_lowercase());
    let mot = mot.trim_end_matches('.');
    if mot.len() < 3 {
        return None;
    }
    MOIS.iter()
        .position(|m| {
            let m = crate::acces::sans_accents(m);
            m == mot || (mot.len() >= 3 && mot != "jui" && m.starts_with(mot))
        })
        .map(|i| i as u32 + 1)
}

fn jours(annee: i32, mois: u32) -> u32 {
    match mois {
        4 | 6 | 9 | 11 => 30,
        2 if annee % 4 == 0 && (annee % 100 != 0 || annee % 400 == 0) => 29,
        2 => 28,
        _ => 31,
    }
}

fn valide(annee: i32, mois: u32, jour: u32) -> bool {
    (1000..=2200).contains(&annee) && (1..=12).contains(&mois) && jour >= 1 && jour <= jours(annee, mois)
}

fn ecrire(annee: i32, mois: u32, jour: u32) -> String {
    let premier = if jour == 1 { "er" } else { "" };
    format!("{jour}{premier} {} {annee}", MOIS[mois as usize - 1])
}

/// Lit une date écrite librement. `None` si le texte est vide, `Err` si on n'y trouve aucune année.
pub fn lire(texte: &str) -> Result<Option<Quand>, &'static str> {
    let texte = texte.split_whitespace().collect::<Vec<_>>().join(" ");
    if texte.is_empty() || texte == "?" {
        return Ok(None);
    }

    // 12/03/1950, 12-03-1950, 12.03.1950 ou 1950-03-12
    let chiffres: Vec<&str> = texte.split(['/', '-', '.', ' ']).collect();
    if chiffres.len() == 3 && chiffres.iter().all(|c| !c.is_empty() && c.bytes().all(|b| b.is_ascii_digit())) {
        let n: Vec<i32> = chiffres.iter().map(|c| c.parse().unwrap_or(0)).collect();
        let (annee, mois, jour) = if chiffres[0].len() == 4 { (n[0], n[1], n[2]) } else { (n[2], n[1], n[0]) };
        if !valide(annee, mois as u32, jour as u32) {
            return Err("Cette date n’existe pas.");
        }
        return Ok(Some(Quand {
            texte: ecrire(annee, mois as u32, jour as u32),
            date: Some(format!("{annee:04}-{mois:02}-{jour:02}")),
            annee: Some(annee),
            precision: "exacte",
        }));
    }

    let annee = texte
        .split(|c: char| !c.is_ascii_digit())
        .find(|mot| mot.len() == 4)
        .and_then(|mot| mot.parse::<i32>().ok())
        .filter(|a| (1000..=2200).contains(a))
        .ok_or("Écris au moins une année, par exemple « vers 1920 ».")?;

    let bas = crate::acces::sans_accents(&texte.to_lowercase());
    let precision = if bas.starts_with("avant") {
        "avant"
    } else if bas.starts_with("apres") {
        "apres"
    } else if bas.starts_with("entre") {
        "entre"
    } else if ["vers", "environ", "sans doute", "peut", "autour"].iter().any(|m| bas.starts_with(m)) || bas.contains(" ou ") {
        "vers"
    } else {
        "exacte"
    };

    let mots: Vec<&str> = texte.split(' ').collect();
    if precision == "exacte" && mots.len() == 3 {
        let jour = mots[0].trim_end_matches("er").parse::<u32>().ok();
        if let (Some(jour), Some(m), Ok(a)) = (jour, mois(mots[1]), mots[2].parse::<i32>()) {
            if !valide(a, m, jour) {
                return Err("Cette date n’existe pas.");
            }
            return Ok(Some(Quand {
                texte: ecrire(a, m, jour),
                date: Some(format!("{a:04}-{m:02}-{jour:02}")),
                annee: Some(a),
                precision: "exacte",
            }));
        }
    }

    Ok(Some(Quand { texte, date: None, annee: Some(annee), precision }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn l(t: &str) -> Quand {
        lire(t).unwrap().unwrap()
    }

    #[test]
    fn les_dates_completes() {
        assert_eq!(l("12/03/1950").date.as_deref(), Some("1950-03-12"));
        assert_eq!(l("1er mars 1950").date.as_deref(), Some("1950-03-01"));
        assert_eq!(l("1 mars 1950").texte, "1er mars 1950");
        assert_eq!(l("3 aout 1897").texte, "3 août 1897");
        assert_eq!(l("1950-03-12").texte, "12 mars 1950");
        assert!(lire("31/02/1950").is_err());
        assert!(lire("31 avril 1950").is_err());
    }

    #[test]
    fn les_dates_imprecises() {
        assert_eq!(l("vers 1850").precision, "vers");
        assert_eq!(l("après mars 1878").precision, "apres");
        assert_eq!(l("avant 1931").precision, "avant");
        assert_eq!(l("entre 1931 et 1941").precision, "entre");
        assert_eq!(l("mars 1869").annee, Some(1869));
        assert_eq!(l("mars 1869").date, None);
        assert_eq!(l("1920").precision, "exacte");
        assert_eq!(lire("  "), Ok(None));
        assert!(lire("il y a longtemps").is_err());
    }
}
