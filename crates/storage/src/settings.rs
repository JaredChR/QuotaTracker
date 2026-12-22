use app_core::{SettingsRepository, StoreError};

use crate::{Database, store_error};

impl SettingsRepository for Database {
    async fn setting(&self, key: &str) -> Result<Option<String>, StoreError> {
        sqlx::query_scalar!("SELECT value FROM setting WHERE key = ?", key)
            .fetch_optional(&self.reader)
            .await
            .map_err(|e| store_error(&e))
    }

    async fn set_setting(&self, key: &str, value: &str) -> Result<(), StoreError> {
        sqlx::query!(
            "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            key,
            value
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(())
    }
}
