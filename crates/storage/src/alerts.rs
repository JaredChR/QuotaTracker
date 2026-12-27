use app_core::{Alert, AlertKind, AlertRepository, StoreError};
use core_domain::{AccountId, WindowKey};
use time::UtcDateTime;

use crate::{Database, domain_error, instant, store_error};

impl AlertRepository for Database {
    async fn record_alerts(&self, alerts: &[Alert]) -> Result<(), StoreError> {
        let mut tx = self.writer.begin().await.map_err(|e| store_error(&e))?;
        for alert in alerts {
            let account = alert.account_id.to_string();
            let window = alert.window.as_ref().map(WindowKey::as_str);
            let kind = alert.kind.to_text();
            let raised = alert.raised_at.unix_timestamp();
            let cycle = alert.cycle_ends_at.map(UtcDateTime::unix_timestamp);
            let seen = alert.seen.then_some(raised);
            let dedup = alert.key();
            sqlx::query!(
                "INSERT INTO alert_event (account_id, window_id, kind, dedup_key, raised_at, seen_at, cycle_ends_at)
                 VALUES (?1, (SELECT id FROM quota_window WHERE account_id = ?1 AND window_key = ?2), ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT (dedup_key) DO NOTHING",
                account,
                window,
                kind,
                dedup,
                raised,
                seen,
                cycle
            )
            .execute(&mut *tx)
            .await
            .map_err(|e| store_error(&e))?;
        }
        tx.commit().await.map_err(|e| store_error(&e))
    }

    async fn alerts_since(&self, since: UtcDateTime) -> Result<Vec<Alert>, StoreError> {
        let since = since.unix_timestamp();
        let rows = sqlx::query!(
            "SELECT a.account_id, w.window_key AS \"window_key?\", a.kind, a.raised_at, a.seen_at, a.read_at, a.cycle_ends_at
             FROM alert_event a LEFT JOIN quota_window w ON w.id = a.window_id
             WHERE a.raised_at >= ? ORDER BY a.raised_at DESC, a.id DESC",
            since
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                Ok(Alert {
                    account_id: AccountId::parse(&row.account_id).map_err(domain_error)?,
                    window: row
                        .window_key
                        .map(WindowKey::new)
                        .transpose()
                        .map_err(domain_error)?,
                    kind: AlertKind::parse(&row.kind).ok_or(StoreError::InvalidData)?,
                    cycle_ends_at: row.cycle_ends_at.map(instant).transpose()?,
                    raised_at: instant(row.raised_at)?,
                    seen: row.seen_at.is_some(),
                    read: row.read_at.is_some(),
                })
            })
            .collect()
    }

    async fn dismiss_alerts(&self, until: UtcDateTime) -> Result<(), StoreError> {
        let until = until.unix_timestamp();
        sqlx::query!(
            "UPDATE alert_event SET seen_at = ?1 WHERE seen_at IS NULL AND raised_at <= ?1",
            until
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(())
    }

    async fn read_alerts(&self, key: Option<&str>, until: UtcDateTime) -> Result<(), StoreError> {
        let until = until.unix_timestamp();
        sqlx::query!(
            "UPDATE alert_event SET read_at = ?1
             WHERE read_at IS NULL AND raised_at <= ?1 AND (?2 IS NULL OR dedup_key = ?2)",
            until,
            key
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(())
    }

    async fn prune_alerts(&self, cutoff: UtcDateTime) -> Result<(), StoreError> {
        let cutoff = cutoff.unix_timestamp();
        sqlx::query!("DELETE FROM alert_event WHERE raised_at < ?", cutoff)
            .execute(&self.writer)
            .await
            .map_err(|e| store_error(&e))?;
        Ok(())
    }
}
