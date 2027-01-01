use laravel::db::Transaction;

/// Les liens d'envoi d'images. Le SQL est dans `database/sql/depots.sql`.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(include_str!("../sql/depots.sql")).unprepared().await?;
    Ok(())
}
