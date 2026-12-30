use laravel::http::middleware::{LimitBody, Throttle};
use laravel::prelude::*;

use crate::mcp;

/// La porte des IA : pas de session ni de cookie, seulement un jeton créé par l'administrateur.
pub fn routes(route: &mut Router) {
    route
        .middleware(LimitBody::bytes(512 * 1024))
        .middleware(Throttle::per_minute(120).bucket("mcp"))
        .group(|route| {
            route.post("/mcp", mcp::recevoir);
            route.get("/mcp", mcp::recevoir);
            route.delete("/mcp", mcp::recevoir);
        });
}
