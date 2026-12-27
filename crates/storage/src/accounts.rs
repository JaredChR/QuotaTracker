use app_core::{Account, AccountChanges, AccountRepository, SecretRef, StoreError};
use core_domain::{AccountId, Alias, ProviderId};

use crate::{Database, domain_error, instant, store_error};

impl AccountRepository for Database {
    async fn add_account(&self, account: &Account) -> Result<(), StoreError> {
        let (id, provider, alias) = (
            account.id.to_string(),
            account.provider_id.as_str(),
            account.alias.as_str(),
        );
        let created_at = account.created_at.unix_timestamp();
        let secret_ref = account.secret_ref.map(|r| r.to_string());
        sqlx::query!(
            "INSERT INTO account (id, provider_id, alias, color, secret_ref, identity_hash, paused, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            id,
            provider,
            alias,
            account.color,
            secret_ref,
            account.identity_hash,
            account.paused,
            created_at
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(())
    }

    async fn list_accounts(&self) -> Result<Vec<Account>, StoreError> {
        let rows = sqlx::query!(
            r#"SELECT id, provider_id, alias, color, secret_ref, identity_hash, paused AS "paused: bool", created_at
               FROM account ORDER BY created_at, id"#
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                Ok(Account {
                    id: AccountId::parse(&row.id).map_err(domain_error)?,
                    provider_id: ProviderId::new(row.provider_id).map_err(domain_error)?,
                    alias: Alias::new(row.alias).map_err(domain_error)?,
                    color: row.color,
                    secret_ref: row
                        .secret_ref
                        .map(|r| SecretRef::parse(&r).ok_or(StoreError::InvalidData))
                        .transpose()?,
                    identity_hash: row.identity_hash,
                    paused: row.paused,
                    created_at: instant(row.created_at)?,
                })
            })
            .collect()
    }

    async fn update_account(
        &self,
        id: AccountId,
        changes: &AccountChanges,
    ) -> Result<(), StoreError> {
        let (id, alias) = (id.to_string(), changes.alias.as_str());
        let result = sqlx::query!(
            "UPDATE account SET alias = ?, color = ?, paused = ? WHERE id = ?",
            alias,
            changes.color,
            changes.paused,
            id
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        found(result.rows_affected())
    }

    async fn set_identity(&self, id: AccountId, hash: &str) -> Result<(), StoreError> {
        let id = id.to_string();
        let result = sqlx::query!(
            "UPDATE account SET identity_hash = ? WHERE id = ?",
            hash,
            id
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        found(result.rows_affected())
    }

    async fn delete_account(&self, id: AccountId) -> Result<(), StoreError> {
        let id = id.to_string();
        let result = sqlx::query!("DELETE FROM account WHERE id = ?", id)
            .execute(&self.writer)
            .await
            .map_err(|e| store_error(&e))?;
        found(result.rows_affected())?;
        // The write-ahead log still holds the deleted pages until it is truncated. A reader can delay
        // that; the next checkpoint finishes the work, so it is not an error.
        let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .execute(&self.writer)
            .await;
        Ok(())
    }
}

fn found(rows: u64) -> Result<(), StoreError> {
    if rows == 0 {
        Err(StoreError::NotFound)
    } else {
        Ok(())
    }
}
