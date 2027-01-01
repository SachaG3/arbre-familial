use laravel::http::middleware::{LimitUploads, Throttle};
use laravel::prelude::*;

use crate::http::handlers::depots;

/// L'envoi des images par une IA : pas de session, seulement le lien que la porte des IA vient de donner.
pub fn routes(route: &mut Router) {
    route.post("/{cle}", depots::recevoir).middleware(LimitUploads::megabytes(120)).middleware(Throttle::per_minute(60).bucket("depot"));
}
