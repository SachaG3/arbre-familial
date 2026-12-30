use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::acces::{self, Visiteur};

/// Rien du site n'est visible sans le mot de passe de la famille.
#[middleware]
pub async fn famille(request: Request, next: Next) -> laravel::Result<Response> {
    let session = request.session()?.clone();
    let donnees = request.wants_json() && request.header("x-inertia").is_none();
    let dedans = match Visiteur::de(&session) {
        Some(v) if v.version == acces::version().await? => Some(v),
        _ => None,
    };
    let Some(visiteur) = dedans else {
        session.forget("visiteur");
        if donnees {
            laravel::abort!(401);
        }
        if request.method() == laravel::http::Method::GET {
            session.put("retour", request.uri().path_and_query().map_or("/", |p| p.as_str()));
        }
        return Ok(Redirect::to("/entree").status(303).into_response());
    };
    if visiteur.nom.is_none() && !request.path().starts_with("/bienvenue") && !donnees {
        return Ok(Redirect::to("/bienvenue").status(303).into_response());
    }

    let reponse = next.run(request).await;
    // Rien de la famille ne doit rester dans un cache partagé ou sur l'ordinateur d'un autre.
    Ok(if reponse.headers().contains_key("cache-control") { reponse } else { reponse.with_header("cache-control", "no-store, private") })
}

/// Les suppressions et les réglages demandent en plus le mot de passe de l'administrateur.
#[middleware]
pub async fn admin(request: Request, next: Next) -> laravel::Result<Response> {
    let session = request.session()?.clone();
    laravel::abort_unless(Visiteur::de(&session).is_some_and(|v| v.admin()), 403)?;
    Ok(next.run(request).await)
}
