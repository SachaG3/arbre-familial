use laravel::http::{Next, middleware};
use laravel::prelude::*;

/// Les en-têtes de sécurité : pas de script venu d'ailleurs, pas d'intégration dans un autre site,
/// pas de moteur de recherche, et aucune adresse de la famille envoyée aux sites visités ensuite.
#[middleware]
pub async fn securiser(request: Request, next: Next) -> Response {
    let https = request.is_secure();
    let dev = laravel::config().app.debug;
    let fichier = request.path().starts_with("/fichiers/");
    let mut reponse = next.run(request).await;
    let csp = if fichier {
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'".to_owned()
    } else {
        let vite = if dev { " http://localhost:5173 ws://localhost:5173 'unsafe-inline'" } else { "" };
        format!(
            "default-src 'self'; script-src 'self'{vite}; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; \
             connect-src 'self'{vite}; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        )
    };
    for (nom, valeur) in [
        ("content-security-policy", csp.as_str()),
        ("referrer-policy", "same-origin"),
        ("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()"),
        ("x-robots-tag", "noindex, nofollow, noarchive, noimageindex"),
        ("cross-origin-opener-policy", "same-origin"),
        ("cross-origin-resource-policy", "same-origin"),
    ] {
        reponse = reponse.with_header(nom, valeur);
    }
    if https {
        reponse = reponse.with_header("strict-transport-security", "max-age=31536000");
    }
    reponse
}
