use laravel::http::middleware::Throttle;
use laravel::prelude::*;
use laravel::rate_limit::Limit;

use crate::http::handlers::{documents, entree, exports, historique, liens, pages, personnes, reglages, souvenirs};
use crate::http::middleware::{admin, famille};

pub fn routes(route: &mut Router) {
    // Les seules pages ouvertes sans mot de passe.
    route.get("/entree", entree::montrer);
    route
        .post("/entree", entree::entrer)
        .middleware(Throttle::per_minute(6).and(Limit::per_hour(40)).bucket("entree"))
        .middleware(Throttle::per_minute(60).bucket("entree-tous").global());

    route
        .post("/entree/admin", entree::entrer_admin)
        .middleware(Throttle::per_minute(5).and(Limit::per_hour(20)).bucket("admin"))
        .middleware(Throttle::per_hour(100).bucket("admin-tous").global());

    route.middleware(famille).group(|route| {
        route.get("/", pages::arbre);
        route.get("/personnes", pages::personnes);
        route.get("/documents", pages::documents);
        route.get("/historique", historique::montrer);
        route.get("/reglages", reglages::montrer);
        route.get("/bienvenue", entree::bienvenue);
        route.post("/bienvenue", entree::se_nommer);
        route.post("/sortie", entree::sortir);
        route
            .post("/admin", entree::devenir_admin)
            .middleware(Throttle::per_minute(5).and(Limit::per_hour(20)).bucket("admin"))
            .middleware(Throttle::per_hour(100).bucket("admin-tous").global());
        route.delete("/admin", entree::quitter_admin);

        route.get("/donnees", pages::donnees);
        route.get("/p/{id}", pages::lien_court);
        route.get("/personnes/{id}/fiche", pages::fiche);
        route.get("/fichiers/{id}", documents::fichier);
        route.get("/fichiers/{id}/vignette", documents::vignette);
        route.get("/fichiers/{id}/telecharger", documents::telecharger);
        route.get("/export/arbre.ged", exports::gedcom);
        route.get("/export/arbre.json", exports::json);

        // Ajouter et corriger : toute la famille, à un rythme humain.
        route.middleware(Throttle::per_minute(60).bucket("ecrire")).group(|route| {
            route.post("/personnes", personnes::ajouter);
            route.put("/personnes/{id}", personnes::modifier);
            route.put("/personnes/{id}/portrait", personnes::portrait);
            route.post("/personnes/{id}/souvenirs", souvenirs::ajouter);
            route.delete("/souvenirs/{id}", souvenirs::supprimer);
            route.post("/liens", liens::ajouter);
            route.put("/liens/union/{id}", liens::modifier_union);
            route.put("/liens/filiation/{id}", liens::certitude);
            route.post("/documents", documents::ajouter);
            route.post("/documents/{id}", documents::modifier);
            route.post("/operations/{id}/annuler", historique::annuler);

            // Supprimer et régler : l'administrateur seulement.
            route.middleware(admin).group(|route| {
                route.delete("/personnes/{id}", personnes::supprimer);
                route.post("/personnes/{id}/fusionner", personnes::fusionner);
                route.delete("/documents/{id}", documents::supprimer);
                route.delete("/liens/{genre}/{id}", liens::supprimer);
                route.put("/reglages", reglages::enregistrer);
                route.put("/reglages/mot-de-passe", reglages::mot_de_passe);
                route.put("/reglages/mail", reglages::mail);
                route.post("/jetons", reglages::creer_jeton);
                route.delete("/jetons/{id}", reglages::revoquer_jeton);
                route.post("/seances/{premier}/annuler", historique::annuler_seance);
                route.post("/operations/{id}/revenir", historique::revenir);
            });
        });
    });

    route.fallback(async || laravel::abort(404));
}
