//! What the windows show: every account with its limits, ready to draw.

use std::collections::HashMap;

use app_core::{
    Account, AccountRepository, Alert, AlertKind, AlertRepository, QuotaRepository, StoreError,
    SyncErrorKind, SyncStatus,
};
use core_domain::{
    AccountId, Amount, Availability, Freshness, Known, QuotaMeasurement, Reading, Reset,
    ResetPrecision, Scope, SourceClass, UnknownReason, WindowKey, WindowKind, rank, summarize,
};
use serde::Serialize;
use time::UtcDateTime;

use crate::alerts;

/// Providers whose values the user types. `manual` is any provider without its own entry.
pub(crate) const MANUAL_PROVIDERS: [&str; 2] = ["gemini-web", "manual"];

/// Name of a provider, which is not translated. The page has the same list in `model.ts`.
pub(crate) fn provider_name(provider: &str) -> Option<&'static str> {
    match provider {
        "anthropic-claude" => Some("Claude"),
        "openai-codex" => Some("Codex"),
        "github-copilot" => Some("GitHub Copilot"),
        "google-antigravity" => Some("Antigravity"),
        "opencode-go" => Some("OpenCode Go"),
        "gemini-web" => Some("Gemini"),
        _ => None,
    }
}

/// Every account, the best one of each provider first.
#[derive(Debug, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Overview {
    pub(crate) accounts: Vec<AccountView>,
    /// The user paused every scheduled sync.
    pub(crate) paused: bool,
    /// What happened and was not dismissed yet, newest first.
    pub(crate) alerts: Vec<AlertView>,
}

/// Something to tell about an account.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct AlertView {
    /// Tells it apart from the others.
    id: String,
    /// Identifier of the account.
    account: String,
    kind: AlertName,
    /// Percentage of use that was reached.
    percent: Option<u8>,
    /// The limit, unless it is about the whole account.
    limit: Option<WindowName>,
    group: Option<String>,
    #[serde(skip)]
    #[cfg_attr(test, ts(skip))]
    window: Option<WindowKey>,
    #[cfg_attr(test, ts(type = "number"))]
    at: i64,
    /// The user marked it as read.
    pub(crate) read: bool,
}

/// What happened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase")]
pub(crate) enum AlertName {
    Used,
    Exhausted,
    Reset,
    SignedOut,
    Failing,
}

impl AlertView {
    pub(crate) fn new(alert: &Alert, limit: Option<&QuotaMeasurement>) -> Self {
        Self {
            id: alert.key(),
            account: alert.account_id.to_string(),
            kind: match alert.kind {
                AlertKind::Used(100) => AlertName::Exhausted,
                AlertKind::Used(_) | AlertKind::Low => AlertName::Used,
                AlertKind::Reset => AlertName::Reset,
                AlertKind::SignedOut => AlertName::SignedOut,
                AlertKind::Failing => AlertName::Failing,
            },
            percent: match alert.kind {
                AlertKind::Used(percent) => Some(percent),
                _ => None,
            },
            limit: limit.map(name),
            group: limit.and_then(group),
            window: alert.window.clone(),
            at: milliseconds(alert.raised_at),
            read: alert.read,
        }
    }

    /// Whether this newer view makes an alert old: it is about the same thing.
    pub(crate) fn replaces(&self, older: &Alert) -> bool {
        self.account == older.account_id.to_string() && self.window == older.window
    }
}

/// One account. Times are Unix milliseconds.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountView {
    id: String,
    provider: String,
    alias: String,
    /// The user types the values.
    manual: bool,
    paused: bool,
    windows: Vec<QuotaView>,
    summary: SummaryView,
    freshness: FreshnessView,
    /// The oldest value on screen.
    #[cfg_attr(test, ts(type = "number | null"))]
    observed_at: Option<i64>,
    source: SourceView,
    error: Option<SyncProblem>,
    #[cfg_attr(test, ts(type = "number | null"))]
    next_sync_at: Option<i64>,
}

/// The tightest limit of an account, which decides how much can be used.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SummaryView {
    /// Percentage left. `null` is unknown and must never be shown as a number.
    left: Option<f64>,
    /// Identifier of the limit that decides.
    window: Option<String>,
    #[cfg_attr(test, ts(type = "number | null"))]
    resets_at: Option<i64>,
    /// Some limit has no value, so less may be left.
    incomplete: bool,
}

/// One limit of an account.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct QuotaView {
    id: String,
    name: WindowName,
    /// The models that share this limit, when it is not for all of them.
    group: Option<String>,
    /// Percentage left. `null` is unknown and must never be shown as a number.
    left: Option<f64>,
    reset: Option<ResetView>,
    /// The limit starts with the first use, so it has no reset yet.
    not_started: bool,
}

/// How to name a limit.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub(crate) enum WindowName {
    Rolling { minutes: u32 },
    Weekly,
    Monthly,
    Other { label: String },
}

/// When a limit starts again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct ResetView {
    #[cfg_attr(test, ts(type = "number"))]
    at: i64,
    approximate: bool,
}

/// How recent the values are.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum FreshnessView {
    Fresh,
    Stale,
    /// A limit started again after its value was read.
    Expired,
    Never,
}

/// Where the values come from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum SourceView {
    Official,
    Local,
    Estimated,
    Manual,
}

/// Why the last sync failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SyncProblem {
    AuthExpired,
    NotEntitled,
    RateLimited,
    CliMissing,
    CliOutdated,
    Timeout,
    Offline,
    UnexpectedFormat,
    Upstream,
    Internal,
}

impl From<SyncErrorKind> for SyncProblem {
    fn from(kind: SyncErrorKind) -> Self {
        match kind {
            SyncErrorKind::AuthExpired => Self::AuthExpired,
            SyncErrorKind::NotEntitled => Self::NotEntitled,
            SyncErrorKind::RateLimited => Self::RateLimited,
            SyncErrorKind::CliMissing => Self::CliMissing,
            SyncErrorKind::CliOutdated => Self::CliOutdated,
            SyncErrorKind::Timeout => Self::Timeout,
            SyncErrorKind::Offline => Self::Offline,
            SyncErrorKind::UnexpectedFormat => Self::UnexpectedFormat,
            SyncErrorKind::Upstream => Self::Upstream,
            SyncErrorKind::Internal => Self::Internal,
        }
    }
}

pub(crate) type Measurements = HashMap<AccountId, Vec<QuotaMeasurement>>;

/// Keep the order of the limits within each account.
pub(crate) fn by_account(all: Vec<QuotaMeasurement>) -> Measurements {
    let mut grouped = Measurements::new();
    for m in all {
        grouped.entry(m.account_id()).or_default().push(m);
    }
    grouped
}

/// Reads every account as it is at `now`.
pub(crate) async fn read<S>(
    store: &S,
    paused: bool,
    now: UtcDateTime,
) -> Result<Overview, StoreError>
where
    S: AccountRepository + AlertRepository + QuotaRepository,
{
    let mut measurements = by_account(store.latest_measurements().await?);
    let statuses = store.sync_statuses().await?;
    let alerts = alerts::pending(store, now, &measurements, &statuses).await?;
    let mut accounts = Vec::new();
    for account in store.list_accounts().await? {
        let status = statuses.get(&account.id).copied().unwrap_or_default();
        let own = measurements.remove(&account.id).unwrap_or_default();
        accounts.push((
            account.provider_id.clone(),
            summarize(&own, now),
            account,
            own,
            status,
        ));
    }
    // Accounts are compared only inside one provider.
    accounts.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| rank(&a.1, &b.1)));
    Ok(Overview {
        accounts: accounts
            .into_iter()
            .map(|(_, summary, account, own, status)| view(&account, &summary, &own, status, now))
            .collect(),
        paused,
        alerts,
    })
}

fn view(
    account: &Account,
    summary: &core_domain::Summary,
    own: &[QuotaMeasurement],
    status: SyncStatus,
    now: UtcDateTime,
) -> AccountView {
    let provider = account.provider_id.as_str().to_owned();
    let manual = MANUAL_PROVIDERS.contains(&provider.as_str());
    AccountView {
        id: account.id.to_string(),
        alias: account.alias.as_str().to_owned(),
        paused: account.paused,
        windows: own.iter().map(|m| quota(m, now)).collect(),
        summary: SummaryView {
            left: match summary.availability {
                Availability::Available { percent_left } => Some(percent(percent_left)),
                Availability::Exhausted => Some(0.0),
                Availability::Unknown(_) => None,
            },
            window: summary.window.as_ref().map(|key| key.as_str().to_owned()),
            resets_at: summary.resets_at.map(milliseconds),
            incomplete: summary.incomplete,
        },
        freshness: freshness(own, now),
        observed_at: own
            .iter()
            .map(|m| m.validity().observed_at())
            .min()
            .map(milliseconds),
        source: own.first().map_or(
            if manual {
                SourceView::Manual
            } else {
                SourceView::Official
            },
            |m| match m.source() {
                SourceClass::Official => SourceView::Official,
                SourceClass::Local => SourceView::Local,
                SourceClass::Estimated => SourceView::Estimated,
                SourceClass::Manual => SourceView::Manual,
            },
        ),
        error: status.error.map(Into::into),
        next_sync_at: status.next_attempt_at.map(milliseconds),
        provider,
        manual,
    }
}

fn quota(m: &QuotaMeasurement, now: UtcDateTime) -> QuotaView {
    let left = m.current(now).and_then(|reading| {
        if reading.is_exhausted() {
            Some(0.0)
        } else {
            reading.percent_left().map(percent)
        }
    });
    QuotaView {
        id: m.window().key.as_str().to_owned(),
        name: name(m),
        group: group(m),
        left,
        reset: m.reset().known().map(|reset: &Reset| ResetView {
            at: milliseconds(reset.at),
            approximate: reset.precision == ResetPrecision::Approximate,
        }),
        not_started: m.reset().unknown_reason() == Some(UnknownReason::WindowNotStarted),
    }
}

pub(crate) fn group(m: &QuotaMeasurement) -> Option<String> {
    match &m.window().scope {
        Scope::Product => None,
        Scope::ModelGroup(name) => Some(name.clone()),
    }
}

pub(crate) fn name(m: &QuotaMeasurement) -> WindowName {
    match m.window().kind {
        WindowKind::Rolling { minutes } => WindowName::Rolling { minutes },
        WindowKind::Weekly => WindowName::Weekly,
        WindowKind::Monthly => WindowName::Monthly,
        WindowKind::Other => {
            let key = m.window().key.as_str();
            WindowName::Other {
                label: key.rsplit('/').next().unwrap_or(key).to_owned(),
            }
        }
    }
}

/// The worst state of any limit, because the account is only as recent as its oldest value.
fn freshness(own: &[QuotaMeasurement], now: UtcDateTime) -> FreshnessView {
    let any = |state| own.iter().any(|m| m.freshness(now) == state);
    if own.is_empty() {
        FreshnessView::Never
    } else if any(Freshness::Expired) {
        FreshnessView::Expired
    } else if any(Freshness::Stale) || own.iter().all(|m| is_old_unknown(m, now)) {
        FreshnessView::Stale
    } else {
        FreshnessView::Fresh
    }
}

fn is_old_unknown(m: &QuotaMeasurement, now: UtcDateTime) -> bool {
    matches!(m.last_reading(), Known::<Reading>::Unknown(_)) && now > m.validity().stale_after()
}

#[allow(clippy::cast_precision_loss)] // At most 100 million, which an f64 holds exactly.
pub(crate) fn percent(amount: Amount) -> f64 {
    amount.micros() as f64 / 1_000_000.0
}

pub(crate) fn milliseconds(at: UtcDateTime) -> i64 {
    at.unix_timestamp() * 1000
}

#[cfg(test)]
mod tests {
    use app_core::{ManualEntry, ManualWindow, manual_measurements};
    use core_domain::{AccountId, Alias, ProviderId};
    use storage::Database;
    use time::Duration;

    use super::*;

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    async fn add(db: &Database, provider: &str, alias: &str, left: &[(ManualWindow, u8)]) {
        let account = Account {
            id: AccountId::new(uuid::Uuid::new_v4()),
            provider_id: ProviderId::new(provider).unwrap(),
            alias: Alias::new(alias).unwrap(),
            color: "none".into(),
            secret_ref: None,
            identity_hash: None,
            paused: false,
            created_at: NOW,
        };
        db.add_account(&account).await.unwrap();
        if left.is_empty() {
            return;
        }
        let entries: Vec<_> = left
            .iter()
            .map(|&(window, percent_left)| ManualEntry {
                window,
                percent_left,
                resets_at: Some(NOW + Duration::hours(4)),
            })
            .collect();
        let all = manual_measurements(account.id, &entries, NOW).unwrap();
        db.record_success(account.id, &all, NOW, None)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn the_overview_never_invents_a_number() {
        use ManualWindow::{FiveHours, Weekly};
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("a.sqlite"), dir.path(), NOW)
            .await
            .unwrap();
        add(&db, "manual", "never", &[]).await;
        add(&db, "manual", "gone", &[(FiveHours, 0), (Weekly, 50)]).await;
        add(&db, "manual", "half", &[(FiveHours, 90), (Weekly, 50)]).await;
        add(&db, "gemini-web", "other", &[(Weekly, 1)]).await;

        let at = |hours| read(&db, false, NOW + Duration::hours(hours));
        let shown = at(1).await.unwrap().accounts;
        let list: Vec<_> = shown
            .iter()
            .map(|a| (a.alias.as_str(), a.summary.left, a.freshness))
            .collect();
        assert_eq!(
            list,
            [
                ("other", Some(1.0), FreshnessView::Fresh),
                ("half", Some(50.0), FreshnessView::Fresh),
                ("gone", Some(0.0), FreshnessView::Fresh),
                ("never", None, FreshnessView::Never),
            ]
        );
        assert_eq!(shown[1].summary.window.as_deref(), Some("manual/weekly"));
        assert!(shown[1].windows[0].reset.unwrap().approximate);
        assert!(
            shown
                .iter()
                .all(|a| a.manual && a.source == SourceView::Manual)
        );

        // Four hours later the limits started again. Their old values are gone, not 100%.
        let later = at(4).await.unwrap().accounts;
        assert!(later.iter().all(|a| a.summary.left.is_none()));
        assert!(
            later
                .iter()
                .flat_map(|a| &a.windows)
                .all(|w| w.left.is_none())
        );
        assert_eq!(later[0].freshness, FreshnessView::Expired);

        let id = AccountId::parse(&shown[0].id).unwrap();
        db.record_failure(id, SyncErrorKind::Offline, NOW, None)
            .await
            .unwrap();
        let failed = at(1).await.unwrap().accounts;
        assert_eq!(failed[0].error, Some(SyncProblem::Offline));
        assert_eq!(failed[0].summary.left, Some(1.0), "the last value stays");
        db.close().await;
    }
}
