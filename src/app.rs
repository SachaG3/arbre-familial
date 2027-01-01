use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::{LimitBody, LimitUploads};
use laravel::{Application, inertia};

use crate::http::middleware::{HandleInertiaRequests, securiser};
use crate::routes;

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_routing(|routing, _| {
            routing.web(routes::web::routes).routes(routes::ia::routes).api(routes::depot::routes).api_prefix("/depot").health("/up");
        })
        .with_middleware(|middleware, _| {
            // Le site n'écoute que derrière son proxy (Caddy ou Tailscale), dans le réseau privé de Docker.
            middleware.trust_proxies(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "fd00::/8"]);
            middleware.trust_forwarded_headers(["X-Forwarded-For", "X-Forwarded-Proto"]);
            middleware.append(securiser);
            middleware.web(|web| {
                web.append(LimitBody::megabytes(1))
                    .append(LimitUploads::megabytes(120))
                    .append(inertia::middleware(HandleInertiaRequests));
            });
        })
}

pub fn create() -> Application {
    configure().create()
}
