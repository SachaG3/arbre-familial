use laravel::db::Transaction;

/// Les jetons des IA, et l'annulation de toute une session. Le SQL est dans `database/sql/sessions_et_jetons.sql`.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(include_str!("../sql/sessions_et_jetons.sql")).unprepared().await?;
    Ok(())
}
