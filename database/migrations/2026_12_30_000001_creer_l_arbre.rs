use laravel::db::Transaction;

/// Les tables de l'arbre, l'historique et ses déclencheurs. Le SQL est dans `database/sql/arbre.sql`.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(include_str!("../sql/arbre.sql")).unprepared().await?;
    Ok(())
}
