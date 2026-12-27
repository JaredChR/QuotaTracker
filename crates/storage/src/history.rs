use app_core::{DailyUse, HistoryRepository, Sample, StoreError, parse_day};
use core_domain::{AccountId, Amount, Unit, WindowKey};
use time::{Date, UtcDateTime};

use crate::{Database, domain_error, instant, store_error};

fn amount(micros: Option<i64>) -> Result<Option<Amount>, StoreError> {
    micros
        .map(Amount::from_micros)
        .transpose()
        .map_err(domain_error)
}

struct DailyRow {
    account_id: String,
    window_key: String,
    unit: String,
    day_utc: String,
    max_used_micros: Option<i64>,
    limit_micros: Option<i64>,
    exhausted_count: i64,
}

impl TryFrom<DailyRow> for DailyUse {
    type Error = StoreError;

    fn try_from(row: DailyRow) -> Result<Self, StoreError> {
        let limit = if Unit::parse(&row.unit).map_err(domain_error)? == Unit::Percent {
            Some(Amount::HUNDRED)
        } else {
            amount(row.limit_micros)?
        };
        Ok(Self {
            account_id: AccountId::parse(&row.account_id).map_err(domain_error)?,
            window: WindowKey::new(row.window_key).map_err(domain_error)?,
            day: parse_day(&row.day_utc).ok_or(StoreError::InvalidData)?,
            used: amount(row.max_used_micros)?
                .zip(limit)
                .and_then(|(used, limit)| used.percent_of(limit)),
            exhausted: u32::try_from(row.exhausted_count).map_err(|_| StoreError::InvalidData)?,
        })
    }
}

impl HistoryRepository for Database {
    async fn daily_use(&self, since: Date) -> Result<Vec<DailyUse>, StoreError> {
        let since = since.to_string();
        let rows = sqlx::query_as!(DailyRow,
            "SELECT w.account_id, w.window_key, w.unit, d.day_utc, d.max_used_micros, d.limit_micros,
               d.exhausted_count
             FROM quota_daily d JOIN quota_window w ON w.id = d.window_id
             WHERE d.day_utc >= ? ORDER BY w.account_id, w.id, d.day_utc",
            since
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter().map(DailyUse::try_from).collect()
    }

    async fn daily_range(
        &self,
        id: AccountId,
        window: &WindowKey,
        since: Date,
        until: Date,
    ) -> Result<Vec<DailyUse>, StoreError> {
        let (account, key) = (id.to_string(), window.as_str());
        let (since, until) = (since.to_string(), until.to_string());
        let rows = sqlx::query_as!(DailyRow,
            "SELECT w.account_id, w.window_key, w.unit, d.day_utc, d.max_used_micros, d.limit_micros,
               d.exhausted_count
             FROM quota_window w JOIN quota_daily d ON d.window_id = w.id
             WHERE w.account_id = ? AND w.window_key = ? AND d.day_utc >= ? AND d.day_utc < ?
             ORDER BY d.day_utc",
            account, key, since, until
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter().map(DailyUse::try_from).collect()
    }

    async fn samples(
        &self,
        id: AccountId,
        window: &WindowKey,
        since: UtcDateTime,
    ) -> Result<Vec<Sample>, StoreError> {
        let (account, window) = (id.to_string(), window.as_str());
        let since = since.unix_timestamp();
        let rows = sqlx::query!(
            r#"SELECT s.first_observed_at, s.observed_at, s.used_micros, s.remaining_micros AS "remaining!",
                 s.limit_micros AS "limit!", s.resets_at
               FROM quota_snapshot s JOIN quota_window w ON w.id = s.window_id
               WHERE w.account_id = ? AND w.window_key = ? AND s.observed_at >= ?
                 AND s.remaining_micros IS NOT NULL AND s.limit_micros > 0
               ORDER BY s.id"#,
            account,
            window,
            since
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                let remaining = Amount::from_micros(row.remaining).map_err(domain_error)?;
                let limit = Amount::from_micros(row.limit).map_err(domain_error)?;
                let used =
                    amount(row.used_micros)?.unwrap_or_else(|| limit.saturating_sub(remaining));
                Ok(Sample {
                    from: instant(row.first_observed_at)?,
                    to: instant(row.observed_at)?,
                    used: used.percent_of(limit).ok_or(StoreError::InvalidData)?,
                    limit,
                    exhausted: remaining == Amount::ZERO,
                    resets_at: row.resets_at.map(instant).transpose()?,
                })
            })
            .collect()
    }
}
