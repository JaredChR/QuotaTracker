use std::collections::HashMap;

use app_core::{QuotaRepository, StoreError, SyncErrorKind, SyncStatus};
use core_domain::{
    AccountId, Amount, Amounts, Known, PoolId, QuotaMeasurement, QuotaWindow, Reading, Reset,
    ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey, WindowKind,
};
use sqlx::SqliteConnection;
use time::UtcDateTime;

use crate::{Database, domain_error, instant, store_error};

/// Equal values observed within this time extend the previous row. After a longer gap nobody knows
/// what happened in between, so a new row starts.
const MAX_GAP_SECONDS: i64 = 3600;

/// Stored form of the part of a measurement that changes over time.
#[derive(PartialEq, Eq)]
struct Values {
    used: Option<i64>,
    limit: Option<i64>,
    remaining: Option<i64>,
    unknown_reason: Option<String>,
    resets_at: Option<i64>,
    reset_precision: Option<String>,
    reset_unknown_reason: Option<String>,
    source: String,
}

impl Values {
    fn from_domain(m: &QuotaMeasurement) -> Self {
        let amounts = m
            .last_reading()
            .known()
            .map(Reading::amounts)
            .unwrap_or_default();
        let reason = |r: Option<UnknownReason>| r.map(|r| r.as_str().to_owned());
        let reset = m.reset().known();
        Self {
            used: amounts.used.map(Amount::micros),
            limit: amounts.limit.map(Amount::micros),
            remaining: amounts.remaining.map(Amount::micros),
            unknown_reason: reason(m.last_reading().unknown_reason()),
            resets_at: reset.map(|r| r.at.unix_timestamp()),
            reset_precision: reset.map(|r| precision_text(r.precision).to_owned()),
            reset_unknown_reason: reason(m.reset().unknown_reason()),
            source: source_text(m.source()).to_owned(),
        }
    }

    fn reading(&self, unit: Unit) -> Result<Known<Reading>, StoreError> {
        if let Some(reason) = &self.unknown_reason {
            return Ok(Known::Unknown(parse_reason(reason)?));
        }
        let amount = |micros: Option<i64>| {
            micros
                .map(Amount::from_micros)
                .transpose()
                .map_err(domain_error)
        };
        let amounts = Amounts {
            used: amount(self.used)?,
            limit: amount(self.limit)?,
            remaining: amount(self.remaining)?,
        };
        Reading::new(unit, amounts)
            .map(Known::Known)
            .map_err(domain_error)
    }

    fn reset(&self) -> Result<Known<Reset>, StoreError> {
        match (
            self.resets_at,
            self.reset_precision.as_deref(),
            &self.reset_unknown_reason,
        ) {
            (Some(at), Some(precision), None) => Ok(Known::Known(Reset {
                at: instant(at)?,
                precision: parse_precision(precision)?,
            })),
            (None, None, Some(reason)) => Ok(Known::Unknown(parse_reason(reason)?)),
            _ => Err(StoreError::InvalidData),
        }
    }
}

struct StatusRow {
    account_id: String,
    last_attempt_at: i64,
    last_success_at: Option<i64>,
    failure_count: i64,
    error_kind: Option<String>,
    next_attempt_at: Option<i64>,
}

impl TryFrom<StatusRow> for SyncStatus {
    type Error = StoreError;

    fn try_from(row: StatusRow) -> Result<Self, StoreError> {
        Ok(Self {
            last_attempt_at: Some(instant(row.last_attempt_at)?),
            last_success_at: row.last_success_at.map(instant).transpose()?,
            failure_count: u32::try_from(row.failure_count).map_err(|_| StoreError::InvalidData)?,
            error: row
                .error_kind
                .map(|kind| SyncErrorKind::parse(&kind).ok_or(StoreError::InvalidData))
                .transpose()?,
            next_attempt_at: row.next_attempt_at.map(instant).transpose()?,
        })
    }
}

impl QuotaRepository for Database {
    async fn record_success(
        &self,
        id: AccountId,
        measurements: &[QuotaMeasurement],
        at: UtcDateTime,
        next_attempt_at: Option<UtcDateTime>,
    ) -> Result<(), StoreError> {
        if measurements.iter().any(|m| m.account_id() != id) {
            return Err(StoreError::InvalidData);
        }
        let account = id.to_string();
        let (at, next) = (
            at.unix_timestamp(),
            next_attempt_at.map(UtcDateTime::unix_timestamp),
        );
        let mut tx = self.writer.begin().await.map_err(|e| store_error(&e))?;
        sqlx::query!(
            "INSERT INTO sync_status (account_id, last_attempt_at, last_success_at, next_attempt_at)
             VALUES (?1, ?2, ?2, ?3)
             ON CONFLICT (account_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at,
               last_success_at = excluded.last_success_at, next_attempt_at = excluded.next_attempt_at,
               failure_count = 0, error_kind = NULL",
            account,
            at,
            next
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| store_error(&e))?;
        sqlx::query!(
            "UPDATE quota_window SET listed = 0 WHERE account_id = ?",
            account
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| store_error(&e))?;
        for m in measurements {
            record(&mut tx, &account, m)
                .await
                .map_err(|e| store_error(&e))?;
        }
        tx.commit().await.map_err(|e| store_error(&e))
    }

    async fn record_failure(
        &self,
        id: AccountId,
        error: SyncErrorKind,
        at: UtcDateTime,
        next_attempt_at: Option<UtcDateTime>,
    ) -> Result<(), StoreError> {
        let (account, error) = (id.to_string(), error.as_str());
        let (at, next) = (
            at.unix_timestamp(),
            next_attempt_at.map(UtcDateTime::unix_timestamp),
        );
        sqlx::query!(
            "INSERT INTO sync_status (account_id, last_attempt_at, failure_count, error_kind, next_attempt_at)
             VALUES (?, ?, 1, ?, ?)
             ON CONFLICT (account_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at,
               failure_count = failure_count + 1, error_kind = excluded.error_kind,
               next_attempt_at = excluded.next_attempt_at",
            account,
            at,
            error,
            next
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(())
    }

    async fn latest_measurements(&self) -> Result<Vec<QuotaMeasurement>, StoreError> {
        let rows = sqlx::query!(
            r#"SELECT w.account_id, w.window_key, w.kind, w.window_minutes, w.scope, w.unit, w.pool_id,
                 s.observed_at, s.stale_after, s.used_micros, s.limit_micros, s.remaining_micros, s.unknown_reason,
                 s.resets_at, s.reset_precision, s.reset_unknown_reason, s.source_class
               FROM quota_window w
               JOIN quota_snapshot s ON s.id = (SELECT max(id) FROM quota_snapshot WHERE window_id = w.id)
               WHERE w.listed = 1 ORDER BY w.account_id, w.id"#
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                let unit = Unit::parse(&row.unit).map_err(domain_error)?;
                let values = Values {
                    used: row.used_micros,
                    limit: row.limit_micros,
                    remaining: row.remaining_micros,
                    unknown_reason: row.unknown_reason,
                    resets_at: row.resets_at,
                    reset_precision: row.reset_precision,
                    reset_unknown_reason: row.reset_unknown_reason,
                    source: row.source_class,
                };
                let window = QuotaWindow {
                    key: WindowKey::new(row.window_key).map_err(domain_error)?,
                    kind: parse_kind(&row.kind, row.window_minutes)?,
                    scope: Scope::parse(&row.scope).map_err(domain_error)?,
                    unit: unit.clone(),
                    pool: row
                        .pool_id
                        .map(PoolId::new)
                        .transpose()
                        .map_err(domain_error)?,
                };
                QuotaMeasurement::new(
                    AccountId::parse(&row.account_id).map_err(domain_error)?,
                    window,
                    values.reading(unit)?,
                    values.reset()?,
                    parse_source(&values.source)?,
                    Validity::new(instant(row.observed_at)?, instant(row.stale_after)?)
                        .map_err(domain_error)?,
                )
                .map_err(domain_error)
            })
            .collect()
    }

    async fn sync_status(&self, id: AccountId) -> Result<SyncStatus, StoreError> {
        let id = id.to_string();
        let row = sqlx::query_as!(StatusRow,
            "SELECT account_id, last_attempt_at, last_success_at, failure_count, error_kind, next_attempt_at
             FROM sync_status WHERE account_id = ?",
            id
        )
        .fetch_optional(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        row.map_or_else(|| Ok(SyncStatus::default()), SyncStatus::try_from)
    }

    async fn sync_statuses(&self) -> Result<HashMap<AccountId, SyncStatus>, StoreError> {
        let rows = sqlx::query_as!(StatusRow,
            "SELECT account_id, last_attempt_at, last_success_at, failure_count, error_kind, next_attempt_at
             FROM sync_status"
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                let id = AccountId::parse(&row.account_id).map_err(domain_error)?;
                Ok((id, SyncStatus::try_from(row)?))
            })
            .collect()
    }

    async fn prune_history(&self, cutoff: UtcDateTime) -> Result<u64, StoreError> {
        let cutoff = cutoff.unix_timestamp();
        let result = sqlx::query!(
            "DELETE FROM quota_snapshot WHERE observed_at < ?
             AND id NOT IN (SELECT max(id) FROM quota_snapshot GROUP BY window_id)",
            cutoff
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(result.rows_affected())
    }
}

async fn upsert_window(
    db: &mut SqliteConnection,
    account: &str,
    window: &QuotaWindow,
) -> Result<i64, sqlx::Error> {
    let (key, (kind, minutes)) = (window.key.as_str(), kind_columns(window.kind));
    let (scope, unit) = (window.scope.to_text(), window.unit.to_text());
    let pool = window.pool.as_ref().map(PoolId::as_str);
    // An adapter must supply a different key for a different unit. Otherwise
    // returning no row aborts the transaction before it can relabel past data.
    sqlx::query_scalar!(
        "INSERT INTO quota_window (account_id, window_key, kind, window_minutes, scope, unit, pool_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (account_id, window_key) DO UPDATE SET kind = excluded.kind,
           window_minutes = excluded.window_minutes, scope = excluded.scope,
           pool_id = excluded.pool_id, listed = 1
         WHERE unit = excluded.unit
         RETURNING id",
        account,
        key,
        kind,
        minutes,
        scope,
        unit,
        pool
    )
    .fetch_one(db)
    .await
}

struct Previous {
    id: i64,
    at: i64,
    values: Values,
    peak: Option<(i64, i64)>,
}

/// Read the peak alongside the latest observation to avoid an extra round trip.
async fn previous(
    db: &mut SqliteConnection,
    window_id: i64,
    observed_at: i64,
) -> Result<Option<Previous>, sqlx::Error> {
    let row = sqlx::query!(
        r#"SELECT s.id, s.observed_at, s.used_micros, s.limit_micros, s.remaining_micros,
           s.unknown_reason, s.resets_at, s.reset_precision, s.reset_unknown_reason, s.source_class,
           d.max_used_micros, d.limit_micros AS "peak_limit?"
         FROM quota_snapshot s LEFT JOIN quota_daily d
           ON d.window_id = s.window_id AND d.day_utc = date(?2, 'unixepoch')
         WHERE s.window_id = ?1 ORDER BY s.id DESC LIMIT 1"#,
        window_id,
        observed_at
    )
    .fetch_optional(db)
    .await?;
    Ok(row.map(|row| Previous {
        id: row.id,
        at: row.observed_at,
        peak: row
            .max_used_micros
            .zip(row.peak_limit)
            .filter(|&(_, size)| size > 0),
        values: Values {
            used: row.used_micros,
            limit: row.limit_micros,
            remaining: row.remaining_micros,
            unknown_reason: row.unknown_reason,
            resets_at: row.resets_at,
            reset_precision: row.reset_precision,
            reset_unknown_reason: row.reset_unknown_reason,
            source: row.source_class,
        },
    }))
}

async fn record(
    db: &mut SqliteConnection,
    account: &str,
    m: &QuotaMeasurement,
) -> Result<(), sqlx::Error> {
    let window_id = upsert_window(db, account, m.window()).await?;
    let new = Values::from_domain(m);
    let observed_at = m.validity().observed_at().unix_timestamp();
    let stale_after = m.validity().stale_after().unix_timestamp();
    let previous = previous(db, window_id, observed_at).await?;
    let peak = previous.as_ref().and_then(|old| old.peak);
    let newly_exhausted = if new.remaining == Some(0) && new.limit != Some(0) {
        let last = match previous.as_ref().map(|old| &old.values) {
            // A missing reading says nothing about whether the limit recovered.
            Some(old) if old.remaining.is_none() || old.limit == Some(0) => sqlx::query!(
                "SELECT remaining_micros, resets_at FROM quota_snapshot
                     WHERE window_id = ? AND remaining_micros IS NOT NULL AND limit_micros IS NOT 0
                     ORDER BY id DESC LIMIT 1",
                window_id
            )
            .fetch_optional(&mut *db)
            .await?
            .map(|row| (row.remaining_micros, row.resets_at)),
            old => old.map(|old| (old.remaining, old.resets_at)),
        };
        last.is_none_or(|(left, reset)| {
            left != Some(0) || reset.is_some_and(|at| at <= observed_at)
        })
    } else {
        false
    };
    match previous {
        // The same observation was read again.
        Some(old) if old.at == observed_at && old.values == new => return Ok(()),
        Some(old)
            if (0..=MAX_GAP_SECONDS).contains(&(observed_at - old.at)) && old.values == new =>
        {
            sqlx::query!(
                "UPDATE quota_snapshot SET observed_at = ?, stale_after = ? WHERE id = ?",
                observed_at,
                stale_after,
                old.id
            )
            .execute(&mut *db)
            .await?;
        }
        _ => {
            sqlx::query!(
                "INSERT INTO quota_snapshot (window_id, first_observed_at, observed_at, stale_after, used_micros,
                   limit_micros, remaining_micros, unknown_reason, resets_at, reset_precision,
                   reset_unknown_reason, source_class)
                 VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                window_id,
                observed_at,
                stale_after,
                new.used,
                new.limit,
                new.remaining,
                new.unknown_reason,
                new.resets_at,
                new.reset_precision,
                new.reset_unknown_reason,
                new.source
            )
            .execute(&mut *db)
            .await?;
        }
    }
    if new.unknown_reason.is_none() {
        aggregate(
            db,
            window_id,
            observed_at,
            &new,
            peak,
            i64::from(newly_exhausted),
        )
        .await?;
    }
    Ok(())
}

/// Updates the daily row. Samples without a value never reach it, so they cannot count as zero.
async fn aggregate(
    db: &mut SqliteConnection,
    window_id: i64,
    observed_at: i64,
    new: &Values,
    peak: Option<(i64, i64)>,
    newly_exhausted: i64,
) -> Result<(), sqlx::Error> {
    let used = new
        .used
        .or_else(|| Some((new.limit? - new.remaining?).max(0)));
    // Compare fractions in integer arithmetic. SQLite promotes overflowing products to REAL.
    let candidate = used.zip(new.limit).filter(|&(_, size)| size > 0);
    let (best, size) = match (peak, candidate) {
        (Some((old, capacity)), Some((value, limit)))
            if i128::from(value) * i128::from(capacity) > i128::from(old) * i128::from(limit) =>
        {
            (Some(value), Some(limit))
        }
        (Some((old, capacity)), _) => (Some(old), Some(capacity)),
        (None, _) => (used, new.limit),
    };
    sqlx::query!(
        "INSERT INTO quota_daily (window_id, day_utc, max_used_micros, last_used_micros, exhausted_count, samples,
           limit_micros)
         VALUES (?1, date(?2, 'unixepoch'), ?3, ?4, ?5, 1, ?6)
         ON CONFLICT (window_id, day_utc) DO UPDATE SET
           limit_micros = excluded.limit_micros,
           max_used_micros = excluded.max_used_micros,
           last_used_micros = coalesce(excluded.last_used_micros, last_used_micros),
           exhausted_count = exhausted_count + excluded.exhausted_count,
           samples = samples + 1",
        window_id,
        observed_at,
        best,
        used,
        newly_exhausted,
        size
    )
    .execute(db)
    .await?;
    Ok(())
}

const fn kind_columns(kind: WindowKind) -> (&'static str, Option<u32>) {
    match kind {
        WindowKind::Rolling { minutes } => ("rolling", Some(minutes)),
        WindowKind::Weekly => ("weekly", None),
        WindowKind::Monthly => ("monthly", None),
        WindowKind::Other => ("other", None),
    }
}

fn parse_kind(kind: &str, minutes: Option<i64>) -> Result<WindowKind, StoreError> {
    match (kind, minutes) {
        ("rolling", Some(minutes)) => u32::try_from(minutes)
            .map(|minutes| WindowKind::Rolling { minutes })
            .map_err(|_| StoreError::InvalidData),
        ("weekly", None) => Ok(WindowKind::Weekly),
        ("monthly", None) => Ok(WindowKind::Monthly),
        ("other", None) => Ok(WindowKind::Other),
        _ => Err(StoreError::InvalidData),
    }
}

const fn precision_text(precision: ResetPrecision) -> &'static str {
    match precision {
        ResetPrecision::Exact => "exact",
        ResetPrecision::Approximate => "approximate",
    }
}

fn parse_precision(text: &str) -> Result<ResetPrecision, StoreError> {
    match text {
        "exact" => Ok(ResetPrecision::Exact),
        "approximate" => Ok(ResetPrecision::Approximate),
        _ => Err(StoreError::InvalidData),
    }
}

const fn source_text(source: SourceClass) -> &'static str {
    match source {
        SourceClass::Official => "official",
        SourceClass::Local => "local",
        SourceClass::Estimated => "estimated",
        SourceClass::Manual => "manual",
    }
}

fn parse_source(text: &str) -> Result<SourceClass, StoreError> {
    match text {
        "official" => Ok(SourceClass::Official),
        "local" => Ok(SourceClass::Local),
        "estimated" => Ok(SourceClass::Estimated),
        "manual" => Ok(SourceClass::Manual),
        _ => Err(StoreError::InvalidData),
    }
}

fn parse_reason(text: &str) -> Result<UnknownReason, StoreError> {
    UnknownReason::parse(text).ok_or(StoreError::InvalidData)
}
