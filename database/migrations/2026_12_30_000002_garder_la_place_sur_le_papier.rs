use laravel::db::Transaction;

/// La place de chaque personne sur l'arbre papier : sa colonne et sa hauteur.
/// À part des personnes, pour que l'historique ne montre que ce que la famille change.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE papier (
            personne_id bigint PRIMARY KEY REFERENCES personnes(id) ON DELETE CASCADE,
            colonne integer NOT NULL,
            hauteur integer NOT NULL
        )",
    )
    .unprepared()
    .await?;
    Ok(())
}
