//! Ce que le site montre. Postgres prépare directement le JSON, et les détails des personnes
//! en vie sont retirés ici, avant de quitter le serveur.

use laravel::db;
use serde_json::Value;

#[derive(db::FromRow)]
struct Ligne {
    #[db(json)]
    v: Value,
}

fn sortir(ligne: Option<Ligne>) -> Value {
    ligne.map_or(Value::Null, |l| l.v)
}

/// Toutes les personnes et tous les liens, en léger : de quoi dessiner, chercher et filtrer dans le navigateur.
pub async fn arbre(admin: bool) -> laravel::Result<Value> {
    let ligne: Option<Ligne> = db::query!(
        r#"
        WITH p AS (
            SELECT *, NOT {admin} AND NOT details_visibles AND (
                vie = 'vivant' OR (vie = 'inconnu' AND naissance_annee > extract(year FROM now()) - 100)
            ) AS masque
            FROM personnes WHERE supprimee_le IS NULL
        ), docs AS (
            SELECT l.personne_id, count(*) AS n FROM document_personne l
            JOIN documents d ON d.id = l.document_id AND d.supprimee_le IS NULL AND ({admin} OR NOT d.prive)
            GROUP BY 1
        ), mots AS (
            SELECT personne_id, count(*) AS n FROM souvenirs WHERE supprimee_le IS NULL GROUP BY 1
        )
        SELECT jsonb_build_object(
            'version', (SELECT coalesce(max(id), 0) FROM operations),
            'branches', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'cle', cle, 'nom', nom, 'description', description) ORDER BY position, id), '[]') FROM branches),
            'personnes', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'id', p.id, 'prenoms', p.prenoms, 'usuel', p.usuel, 'nom', p.nom, 'nomUsage', p.nom_usage,
                'autreNom', p.autre_nom, 'distinction', p.distinction, 'sexe', p.sexe, 'branche', p.branche_id, 'vie', p.vie,
                'naissance', CASE WHEN p.masque OR (p.naissance_texte IS NULL AND p.naissance_lieu IS NULL) THEN NULL ELSE
                    jsonb_build_object('texte', p.naissance_texte, 'date', p.naissance_date, 'annee', p.naissance_annee, 'precision', p.naissance_precision, 'lieu', p.naissance_lieu) END,
                'mort', CASE WHEN p.masque OR (p.mort_texte IS NULL AND p.mort_lieu IS NULL) THEN NULL ELSE
                    jsonb_build_object('texte', p.mort_texte, 'date', p.mort_date, 'annee', p.mort_annee, 'precision', p.mort_precision, 'lieu', p.mort_lieu) END,
                'metier', CASE WHEN p.masque THEN NULL ELSE p.metier END,
                'masque', nullif(p.masque, false),
                'photo', p.photo_id,
                'papier', (SELECT jsonb_build_array(q.colonne, q.hauteur) FROM papier q WHERE q.personne_id = p.id),
                'docs', docs.n, 'souvenirs', mots.n,
                'ajoutePar', nullif(p.ajoute_par, ''), 'ajouteLe', CASE WHEN p.ajoute_par <> '' THEN p.cree_le END
            )) ORDER BY p.id), '[]') FROM p LEFT JOIN docs ON docs.personne_id = p.id LEFT JOIN mots ON mots.personne_id = p.id),
            'unions', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'id', u.id, 'a', u.a_id, 'b', u.b_id, 'type', u.type, 'finType', u.fin_type)
                || CASE WHEN a.masque OR b.masque THEN '{{}}' ELSE jsonb_build_object('texte', u.date_texte, 'annee', u.date_annee, 'date', u.date_date, 'lieu', u.lieu, 'fin', u.fin_texte) END) ORDER BY u.date_annee NULLS LAST, u.id), '[]')
                FROM unions u JOIN p a ON a.id = u.a_id JOIN p b ON b.id = u.b_id WHERE u.supprimee_le IS NULL),
            'filiations', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'id', f.id, 'parent', f.parent_id, 'enfant', f.enfant_id, 'doute', nullif(f.certitude = 'a_confirmer', false),
                'adoption', nullif(f.genre = 'adoption', false), 'note', f.note)) ORDER BY f.id), '[]')
                FROM filiations f JOIN p a ON a.id = f.parent_id JOIN p b ON b.id = f.enfant_id WHERE f.supprimee_le IS NULL),
            'fratries', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'id', f.id, 'a', f.a_id, 'b', f.b_id, 'doute', nullif(f.certitude = 'a_confirmer', false))) ORDER BY f.id), '[]')
                FROM fratries f JOIN p a ON a.id = f.a_id JOIN p b ON b.id = f.b_id WHERE f.supprimee_le IS NULL)
        ) AS v
        "#
    )
    .select_one_as()
    .await?;
    Ok(sortir(ligne))
}

/// La fiche complète d'une personne : son texte, ses documents, les souvenirs et les derniers changements.
pub async fn fiche(id: i64, admin: bool, visiteur: &str) -> laravel::Result<Option<Value>> {
    let ligne: Option<Ligne> = db::query!(
        r#"
        SELECT jsonb_build_object(
            'id', p.id,
            'notes', CASE WHEN {admin} OR p.details_visibles OR NOT (
                p.vie = 'vivant' OR (p.vie = 'inconnu' AND p.naissance_annee > extract(year FROM now()) - 100)) THEN p.notes ELSE '' END,
            'detailsVisibles', p.details_visibles,
            'ajoutePar', p.ajoute_par, 'creeLe', p.cree_le, 'modifieLe', p.modifie_le,
            'souvenirs', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'texte', s.texte, 'auteur', s.auteur, 'creeLe', s.cree_le,
                    'aMoi', EXISTS (SELECT 1 FROM journal j JOIN operations o ON o.id = j.operation_id
                        WHERE j.relation = 'souvenirs' AND j.ligne = s.id AND j.genre = 'I' AND o.visiteur = {visiteur})) ORDER BY s.id), '[]')
                FROM souvenirs s WHERE s.personne_id = p.id AND s.supprimee_le IS NULL),
            'operations', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (
                SELECT o.id, o.auteur, o.resume, o.cree_le AS "creeLe", o.annulee_le IS NOT NULL AS annulee
                FROM operations o WHERE o.personne_id = p.id ORDER BY o.id DESC LIMIT 12) x)
        ) AS v
        FROM personnes p WHERE p.id = {id} AND p.supprimee_le IS NULL
        "#
    )
    .select_one_as()
    .await?;
    let Some(mut v) = ligne.map(|l| l.v) else { return Ok(None) };
    v["documents"] = documents(admin, Some(id)).await?;
    Ok(Some(v))
}

pub async fn documents(admin: bool, personne: Option<i64>) -> laravel::Result<Value> {
    let ligne: Option<Ligne> = db::query!(
        r#"
        SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'id', d.id, 'numero', d.numero, 'titre', d.titre, 'sousTitre', d.sous_titre, 'type', d.type,
            'description', nullif(d.description, ''), 'source', d.source, 'url', d.url, 'noteImage', d.note_image,
            'branche', d.branche_id, 'prive', nullif(d.prive, false), 'ajoutePar', nullif(d.ajoute_par, ''), 'creeLe', d.cree_le,
            'personnes', (SELECT coalesce(jsonb_agg(l.personne_id ORDER BY l.id), '[]') FROM document_personne l
                JOIN personnes q ON q.id = l.personne_id AND q.supprimee_le IS NULL WHERE l.document_id = d.id),
            'fichiers', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', f.id, 'nom', f.nom, 'mime', f.mime, 'taille', f.taille,
                'largeur', f.largeur, 'hauteur', f.hauteur, 'legende', f.legende)) ORDER BY f.position, f.id), '[]')
                FROM fichiers f WHERE f.document_id = d.id AND f.supprimee_le IS NULL)
        )) ORDER BY d.numero NULLS LAST, d.id), '[]') AS v
        FROM documents d
        WHERE d.supprimee_le IS NULL AND ({admin} OR NOT d.prive)
          AND ({personne}::bigint IS NULL OR EXISTS (SELECT 1 FROM document_personne l WHERE l.document_id = d.id AND l.personne_id = {personne}))
        "#
    )
    .select_one_as()
    .await?;
    Ok(sortir(ligne))
}

/// L'historique par session, de la plus récente à la plus ancienne. Une session, c'est tout ce que quelqu'un
/// a fait depuis le même appareil sans s'arrêter plus de deux heures.
pub async fn seances(admin: bool, visiteur: &str, avant: Option<i64>) -> laravel::Result<Value> {
    let ligne: Option<Ligne> = db::query!(
        r#"
        WITH o AS (
            SELECT *, coalesce(visiteur, '') AS qui,
                coalesce(cree_le - lag(cree_le) OVER (PARTITION BY coalesce(visiteur, '') ORDER BY id) > interval '2 hours', true) AS debut
            FROM operations WHERE genre <> 'connexion'
        ), n AS (
            SELECT o.*, count(*) FILTER (WHERE debut) OVER (PARTITION BY qui ORDER BY id) AS rang,
                annulee_le IS NULL AND EXISTS (SELECT 1 FROM journal j WHERE j.operation_id = o.id) AS vif
            FROM o
        ), s AS (
            SELECT qui, rang, min(id) AS premier, max(id) AS dernier, min(cree_le) AS debut, max(cree_le) AS fin,
                (array_agg(auteur ORDER BY id DESC))[1] AS auteur, count(*) AS total, count(*) FILTER (WHERE vif) AS vifs
            FROM n GROUP BY qui, rang HAVING {avant}::bigint IS NULL OR max(id) < {avant}
            ORDER BY max(id) DESC LIMIT 15
        )
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'premier', s.premier, 'dernier', s.dernier, 'debut', s.debut, 'fin', s.fin, 'auteur', s.auteur, 'total', s.total, 'vifs', s.vifs,
            'ia', s.qui LIKE 'jeton-%', 'aMoi', s.qui = {visiteur},
            'operations', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id DESC) FROM (
                SELECT n.id, n.genre, n.resume, n.personne_id AS personne, n.document_id AS document, n.cree_le AS "creeLe",
                    n.annulee_le AS "annuleeLe", n.annulee_par AS "annuleePar", n.vif AND ({admin} OR n.visiteur = {visiteur}) AS annulable, n.vif
                FROM n WHERE n.qui = s.qui AND n.rang = s.rang ORDER BY n.id DESC LIMIT 200) x)
        ) ORDER BY s.dernier DESC), '[]') AS v FROM s
        "#
    )
    .select_one_as()
    .await?;
    Ok(sortir(ligne))
}

/// Ce que l'administrateur a supprimé, pour pouvoir le remettre.
pub async fn corbeille() -> laravel::Result<Value> {
    let ligne: Option<Ligne> = db::query!(
        r#"
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.quand DESC), '[]') AS v FROM (
            SELECT 'personne' AS genre, id, concat_ws(' ', usuel, nom) AS titre, supprimee_le AS quand FROM personnes WHERE supprimee_le IS NOT NULL
            UNION ALL
            SELECT 'document', id, titre, supprimee_le FROM documents WHERE supprimee_le IS NOT NULL) x
        "#
    )
    .select_one_as()
    .await?;
    Ok(sortir(ligne))
}
