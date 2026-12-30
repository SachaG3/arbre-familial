//! Le rangement des documents dans le stockage S3, avec une petite image pour les listes.

use std::io::Cursor;

use image::{ImageFormat, ImageReader, Limits, imageops::FilterType};
use laravel::{db, storage};

const COTE_VIGNETTE: u32 = 560;

pub struct Fichier<'a> {
    pub document: Option<i64>,
    pub nom: &'a str,
    pub legende: Option<&'a str>,
    pub position: i32,
}

struct Contenu {
    mime: &'static str,
    extension: &'static str,
    taille: Option<(u32, u32)>,
    vignette: Option<Vec<u8>>,
}

/// Regarde ce que le fichier contient vraiment. Son nom et son type annoncé ne comptent pas.
fn examiner(octets: &[u8]) -> Result<Contenu, &'static str> {
    if octets.starts_with(b"%PDF-") {
        return Ok(Contenu { mime: "application/pdf", extension: "pdf", taille: None, vignette: None });
    }
    let mut lecteur = ImageReader::new(Cursor::new(octets)).with_guessed_format().map_err(|_| "Ce fichier est illisible.")?;
    let (mime, extension) = match lecteur.format() {
        Some(ImageFormat::Jpeg) => ("image/jpeg", "jpg"),
        Some(ImageFormat::Png) => ("image/png", "png"),
        Some(ImageFormat::WebP) => ("image/webp", "webp"),
        Some(ImageFormat::Gif) => ("image/gif", "gif"),
        _ => return Err("Envoie une image (JPG, PNG, WebP) ou un PDF."),
    };
    let mut limites = Limits::default();
    limites.max_image_width = Some(20_000);
    limites.max_image_height = Some(20_000);
    limites.max_alloc = Some(600 * 1024 * 1024);
    lecteur.limits(limites);
    let mut decodeur = lecteur.into_decoder().map_err(|_| "Cette image est abîmée ou trop grande.")?;
    let sens = image::ImageDecoder::orientation(&mut decodeur).unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut image = image::DynamicImage::from_decoder(decodeur).map_err(|_| "Cette image est abîmée ou trop grande.")?;
    image.apply_orientation(sens);
    let taille = (image.width(), image.height());
    let petite = if taille.0.max(taille.1) > COTE_VIGNETTE { image.resize(COTE_VIGNETTE, COTE_VIGNETTE * 2, FilterType::Triangle) } else { image };
    let mut vignette = Vec::new();
    let encodeur = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut vignette, 78);
    petite.to_rgb8().write_with_encoder(encodeur).map_err(|_| "Cette image est abîmée.")?;
    Ok(Contenu { mime, extension, taille: Some(taille), vignette: Some(vignette) })
}

/// Range un fichier et note sa ligne. L'erreur intérieure est un message pour la personne qui envoie.
pub async fn ranger(octets: Vec<u8>, f: Fichier<'_>) -> laravel::Result<Result<i64, &'static str>> {
    let taille = octets.len() as i64;
    let examen = tokio::task::spawn_blocking(move || examiner(&octets).map(|c| (c, octets))).await.map_err(|e| laravel::Error::msg(e.to_string()))?;
    let (contenu, octets) = match examen {
        Ok(ok) => ok,
        Err(message) => return Ok(Err(message)),
    };
    let cle = laravel::str::uuid();
    let chemin = format!("documents/{cle}.{}", contenu.extension);
    storage::put(&chemin, octets).await?;
    let vignette = match contenu.vignette {
        Some(v) => {
            let chemin = format!("vignettes/{cle}.jpg");
            storage::put(&chemin, v).await?;
            Some(chemin)
        }
        None => None,
    };
    let (largeur, hauteur) = (contenu.taille.map(|t| t.0 as i32), contenu.taille.map(|t| t.1 as i32));
    let mime = contenu.mime;
    let Fichier { document, nom, legende, position } = f;
    let id = db::query!(
        "INSERT INTO fichiers (document_id, chemin, vignette, nom, mime, taille, largeur, hauteur, legende, position)
         VALUES ({document}, {chemin}, {vignette}, {nom}, {mime}, {taille}, {largeur}, {hauteur}, {legende}, {position}) RETURNING id"
    )
    .insert_returning_id()
    .await?;
    Ok(Ok(id.unwrap_or_default()))
}
