//! History, plans and export. Everything comes from the local file; nothing asks a provider.

use std::{
    collections::{BTreeMap, HashMap},
    fs::File,
    io::Write,
    path::{Path, PathBuf},
};

use app_core::{
    Account, AccountRepository, Billing, HistoryRepository, PlanKind, PlanRepository, Price,
    Projection, QuotaRepository, Sample, StoreError, Subscription, parse_day, project,
    use_by_day_since, use_by_hour,
};
use core_domain::{AccountId, QuotaMeasurement, WindowKey};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use time::{Duration, OffsetDateTime, UtcDateTime, UtcOffset};

use crate::{
    accounts::{core, parse_id},
    ipc::CommandError,
    overview::{WindowName, group, milliseconds, name, percent, provider_name},
    state::{Storage, announce},
};

/// Oldest day that a chart shows.
const HISTORY: Duration = Duration::days(366);
/// The detailed values are kept for this long.
const DETAIL: Duration = Duration::days(90);
/// Longer than the longest limit.
const PERIOD: Duration = Duration::days(32);

/// A limit with what its history says.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct LimitView {
    account: String,
    window: String,
    name: WindowName,
    group: Option<String>,
    projection: ProjectionView,
}

/// What can happen at the current rate. Times are Unix milliseconds.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum ProjectionView {
    Unknown,
    Lasts {
        /// Estimated percentage left at the reset at the faster rate.
        left: Option<f64>,
    },
    RunsOut {
        #[cfg_attr(test, ts(type = "number"))]
        from: i64,
        /// `null` when the slower estimate falls outside the period or forecast horizon.
        #[cfg_attr(test, ts(type = "number | null"))]
        to: Option<i64>,
    },
}

/// The highest use of a local day.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct DayView {
    day: String,
    used: Option<f64>,
    exhausted: u32,
}

/// The history of one limit.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct HistoryView {
    /// Oldest first. Days without data are missing.
    days: Vec<DayView>,
    /// Percentage points used in each local hour, during the last 90 days.
    hours: Vec<f64>,
}

/// How the user got a plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum PlanKindView {
    Paid,
    Free,
    Student,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum BillingView {
    Monthly,
    Yearly,
}

/// What the user typed about a plan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SubscriptionView {
    plan: Option<String>,
    kind: PlanKindView,
    /// In the smallest unit of the currency.
    #[cfg_attr(test, ts(type = "number | null"))]
    price_minor: Option<i64>,
    currency: Option<String>,
    billing: BillingView,
    /// Such as `2025-02-01`.
    renews_on: Option<String>,
}

/// What the user told about an account.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct PlanView {
    account: String,
    subscription: Option<SubscriptionView>,
}

/// Form of an exported file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ExportFormat {
    Csv,
    Json,
}

impl From<Projection> for ProjectionView {
    fn from(projection: Projection) -> Self {
        match projection {
            Projection::Unknown => Self::Unknown,
            Projection::Lasts { left } => Self::Lasts {
                left: left.map(percent),
            },
            Projection::RunsOut { from, to } => Self::RunsOut {
                from: milliseconds(from),
                to: to.map(milliseconds),
            },
        }
    }
}

impl From<Subscription> for SubscriptionView {
    fn from(s: Subscription) -> Self {
        let (price_minor, currency) = s.price.map(|p| (p.minor, p.currency)).unzip();
        Self {
            plan: s.plan,
            kind: match s.kind {
                PlanKind::Paid => PlanKindView::Paid,
                PlanKind::Free => PlanKindView::Free,
                PlanKind::Student => PlanKindView::Student,
            },
            price_minor,
            currency,
            billing: match s.billing {
                Billing::Monthly => BillingView::Monthly,
                Billing::Yearly => BillingView::Yearly,
            },
            renews_on: s.renews_on.map(|day| day.to_string()),
        }
    }
}

impl TryFrom<SubscriptionView> for Subscription {
    type Error = CommandError;

    fn try_from(view: SubscriptionView) -> Result<Self, CommandError> {
        let day = |text: String| parse_day(&text).ok_or(CommandError::InvalidPlan);
        let price = match (view.price_minor, view.currency) {
            (Some(minor), Some(currency)) => Some(Price { minor, currency }),
            (None, _) => None,
            (Some(_), None) => return Err(CommandError::InvalidPlan),
        };
        let subscription = Self {
            plan: view.plan.map(|plan| plan.trim().to_owned()),
            kind: match view.kind {
                PlanKindView::Paid => PlanKind::Paid,
                PlanKindView::Free => PlanKind::Free,
                PlanKindView::Student => PlanKind::Student,
            },
            price,
            billing: match view.billing {
                BillingView::Monthly => Billing::Monthly,
                BillingView::Yearly => Billing::Yearly,
            },
            renews_on: view.renews_on.map(day).transpose()?,
        };
        if subscription.is_valid() {
            Ok(subscription)
        } else {
            Err(CommandError::InvalidPlan)
        }
    }
}

async fn recent_samples(
    database: &impl HistoryRepository,
    m: &QuotaMeasurement,
    now: UtcDateTime,
) -> Result<Vec<Sample>, StoreError> {
    let since = now.saturating_sub(PERIOD);
    database
        .samples(m.account_id(), &m.window().key, since)
        .await
}

async fn limits<S>(
    database: &S,
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<LimitView>, StoreError>
where
    S: HistoryRepository + QuotaRepository,
{
    let mut views = Vec::new();
    for m in database.latest_measurements().await? {
        // Reading the samples is slow, so the other accounts are not read.
        if m.account_id() != account {
            continue;
        }
        views.push(LimitView {
            account: m.account_id().to_string(),
            window: m.window().key.as_str().to_owned(),
            name: name(&m),
            group: group(&m),
            // The samples query omits unknown readings. Never let a previous value stand
            // in for a missing or expired one when projecting the current period.
            projection: if m
                .current(now)
                .and_then(core_domain::Reading::percent_left)
                .is_some_and(|left| left != core_domain::Amount::ZERO)
            {
                project(
                    &recent_samples(database, &m, now).await?,
                    m.window().kind,
                    now,
                )
                .into()
            } else {
                ProjectionView::Unknown
            },
        });
    }
    Ok(views)
}

/// Returns each limit and its projection. The chart summarises its own local days.
#[tauri::command]
pub(crate) async fn list_limits(
    storage: State<'_, Storage>,
    account: String,
) -> Result<Vec<LimitView>, CommandError> {
    let id = parse_id(&account)?;
    Ok(limits(&core(&storage)?.database, id, UtcDateTime::now()).await?)
}

/// Returns the history of one limit.
#[tauri::command]
pub(crate) async fn limit_history(
    storage: State<'_, Storage>,
    account: String,
    window: String,
) -> Result<HistoryView, CommandError> {
    let id = parse_id(&account)?;
    let window = WindowKey::new(window).map_err(|_| CommandError::NotFound)?;
    let local = |at: UtcDateTime| {
        let at = OffsetDateTime::from(at);
        let offset = UtcOffset::local_offset_at(at).unwrap_or(UtcOffset::UTC);
        at.to_offset(offset)
    };
    let database = &core(&storage)?.database;
    Ok(history(database, id, &window, UtcDateTime::now(), local).await?)
}

#[allow(clippy::cast_precision_loss)] // Sums of percentages in millionths, far below 2^53.
async fn history(
    database: &impl HistoryRepository,
    id: AccountId,
    window: &WindowKey,
    now: UtcDateTime,
    local: impl Fn(UtcDateTime) -> OffsetDateTime,
) -> Result<HistoryView, StoreError> {
    // The first UTC day of detail may be incomplete. Split at the following UTC
    // midnight before applying local offsets so each observation counts once.
    let since = now
        .saturating_sub(DETAIL)
        .date()
        .next_day()
        .ok_or(StoreError::InvalidData)?;
    let days = database
        .daily_range(id, window, now.saturating_sub(HISTORY).date(), since)
        .await?;
    let samples = database
        .samples(id, window, now.saturating_sub(DETAIL))
        .await?;
    let mut daily: BTreeMap<_, _> = days
        .into_iter()
        .map(|d| (d.day, (d.used, d.exhausted)))
        .collect();
    let start = UtcDateTime::new(since, time::Time::MIDNIGHT);
    for (day, (used, exhausted)) in use_by_day_since(&samples, start, |at| local(at).date()) {
        // West of UTC the first local day can share a label with the last UTC day.
        let entry = daily.entry(day).or_default();
        entry.0 = entry.0.max(Some(used));
        entry.1 += exhausted;
    }
    Ok(HistoryView {
        days: daily
            .into_iter()
            .map(|(day, (used, exhausted))| DayView {
                day: day.to_string(),
                used: used.map(percent),
                exhausted,
            })
            .collect(),
        hours: use_by_hour(&samples, |at| local(at).hour())
            .map(|micros| micros as f64 / 1_000_000.0)
            .to_vec(),
    })
}

async fn plans<S>(database: &S) -> Result<Vec<PlanView>, StoreError>
where
    S: AccountRepository + PlanRepository,
{
    let mut subscriptions: HashMap<_, _> = database.subscriptions().await?.into_iter().collect();
    let accounts = database.list_accounts().await?;
    Ok(accounts
        .into_iter()
        .map(|account| PlanView {
            account: account.id.to_string(),
            subscription: subscriptions.remove(&account.id).map(Into::into),
        })
        .collect())
}

/// Returns what the user told about each account.
#[tauri::command]
pub(crate) async fn list_plans(storage: State<'_, Storage>) -> Result<Vec<PlanView>, CommandError> {
    Ok(plans(&core(&storage)?.database).await?)
}

/// Stores or removes what the user typed about a plan.
#[tauri::command]
pub(crate) async fn set_subscription(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    subscription: Option<SubscriptionView>,
) -> Result<(), CommandError> {
    let subscription = subscription.map(Subscription::try_from).transpose()?;
    let database = &core(&storage)?.database;
    database
        .set_subscription(parse_id(&id)?, subscription.as_ref())
        .await?;
    announce(&app);
    Ok(())
}

/// One exported row.
#[derive(Debug, PartialEq, Serialize)]
struct Row {
    /// Provider and number. The names that the user chose can say who they are, so they are not exported.
    account: String,
    limit: String,
    day_utc: String,
    max_used_percent: Option<f64>,
    times_exhausted: u32,
}

async fn rows<S>(database: &S) -> Result<Vec<Row>, StoreError>
where
    S: AccountRepository + HistoryRepository,
{
    let labels = labels(&database.list_accounts().await?);
    let days = database.daily_use(UtcDateTime::UNIX_EPOCH.date()).await?;
    Ok(days
        .into_iter()
        .map(|d| Row {
            account: labels.get(&d.account_id).cloned().unwrap_or_default(),
            limit: d.window.as_str().to_owned(),
            day_utc: d.day.to_string(),
            max_used_percent: d.used.map(percent),
            times_exhausted: d.exhausted,
        })
        .collect())
}

fn labels(accounts: &[Account]) -> HashMap<AccountId, String> {
    let mut count: HashMap<&str, u32> = HashMap::new();
    accounts
        .iter()
        .map(|account| {
            let provider = account.provider_id.as_str();
            let number = count.entry(provider).or_default();
            *number += 1;
            let provider = provider_name(provider).unwrap_or("Other");
            (account.id, format!("{provider} {number}"))
        })
        .collect()
}

/// A field that a spreadsheet reads as text and never as a formula.
fn csv_text(text: &str) -> String {
    let formula = text.starts_with(['=', '+', '-', '@', '\t', '\r']);
    let text = text.replace('"', "\"\"");
    format!("\"{}{text}\"", if formula { "'" } else { "" })
}

fn to_csv(rows: &[Row]) -> String {
    let mut text = "account,limit,day_utc,max_used_percent,times_exhausted\r\n".to_owned();
    for row in rows {
        let used = row
            .max_used_percent
            .map_or_else(String::new, |used| used.to_string());
        let fields = [
            csv_text(&row.account),
            csv_text(&row.limit),
            row.day_utc.clone(),
            used,
            row.times_exhausted.to_string(),
        ];
        text.push_str(&fields.join(","));
        text.push_str("\r\n");
    }
    text
}

/// Writes a new file and never replaces one.
fn write_new(dir: &Path, stem: &str, extension: &str, text: &str) -> std::io::Result<PathBuf> {
    for number in 1..100 {
        let suffix = if number == 1 {
            String::new()
        } else {
            format!("-{number}")
        };
        let path = dir.join(format!("{stem}{suffix}.{extension}"));
        match File::create_new(&path) {
            Ok(mut file) => {
                let written = file.write_all(text.as_bytes());
                drop(file);
                if written.is_err() {
                    // Half a file looks like a good one.
                    let _ = std::fs::remove_file(&path);
                }
                return written.map(|()| path);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(std::io::ErrorKind::AlreadyExists.into())
}

/// Writes the daily history in the Downloads folder and returns the path of the file.
#[tauri::command]
pub(crate) async fn export_history(
    app: AppHandle,
    storage: State<'_, Storage>,
    format: ExportFormat,
) -> Result<String, CommandError> {
    let rows = rows(&core(&storage)?.database).await?;
    let dir = app
        .path()
        .download_dir()
        .map_err(|_| CommandError::Export)?;
    let (extension, text) = match format {
        ExportFormat::Csv => ("csv", to_csv(&rows)),
        ExportFormat::Json => (
            "json",
            serde_json::to_string_pretty(&rows).map_err(|_| CommandError::Export)?,
        ),
    };
    let stem = format!("argos-{}", UtcDateTime::now().date());
    let path = write_new(&dir, &stem, extension, &text).map_err(|_| CommandError::Export)?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use app_core::{ManualEntry, ManualWindow, manual_measurements};
    use core_domain::{Alias, PoolId, ProviderId};
    use storage::Database;

    use super::*;

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    struct Fixture {
        _dir: tempfile::TempDir,
        db: Database,
    }

    impl Fixture {
        async fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let file = dir.path().join("a.sqlite");
            let db = Database::open(&file, dir.path(), NOW).await.unwrap();
            Self { _dir: dir, db }
        }

        async fn add(&self, provider: &str, alias: &str, left: &[(i64, u8)]) -> AccountId {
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
            self.db.add_account(&account).await.unwrap();
            for &(minute, percent_left) in left {
                let at = NOW + Duration::minutes(minute);
                let entry = ManualEntry {
                    window: ManualWindow::FiveHours,
                    percent_left,
                    resets_at: Some(NOW + Duration::hours(4)),
                };
                let all = manual_measurements(account.id, &[entry], at).unwrap();
                self.db
                    .record_success(account.id, &all, at, None)
                    .await
                    .unwrap();
            }
            account.id
        }
    }

    #[tokio::test]
    async fn a_limit_has_its_past_and_its_projection() {
        let f = Fixture::new().await;
        let id = f
            .add("gemini-web", "A", &[(0, 90), (30, 60), (60, 30)])
            .await;
        let now = NOW + Duration::minutes(60);
        let all = limits(&f.db, id, now).await.unwrap();
        assert_eq!(all.len(), 1);
        assert!(matches!(
            all[0].projection,
            ProjectionView::RunsOut { to: Some(_), .. }
        ));
        let window = WindowKey::new(all[0].window.clone()).unwrap();
        let past = history(&f.db, id, &window, now, OffsetDateTime::from)
            .await
            .unwrap();
        assert_eq!(past.days.len(), 1);
        assert_eq!((past.days[0].used, past.days[0].exhausted), (Some(70.0), 0));
        assert_eq!((past.hours[0], past.hours[1]), (30.0, 30.0));
    }

    #[tokio::test]
    async fn the_boundary_between_utc_and_local_days_keeps_each_event_once() {
        let f = Fixture::new().await;
        let id = f.add("manual", "A", &[(0, 0), (100, 90), (120, 0)]).await;
        let key = f.db.latest_measurements().await.unwrap()[0]
            .window()
            .key
            .clone();
        // At the cutoff midnight has not yet reached the local clock.
        let now = NOW + DETAIL + Duration::minutes(30);
        let west = UtcOffset::from_hms(-1, 0, 0).unwrap();
        let past = history(&f.db, id, &key, now, |at| {
            OffsetDateTime::from(at).to_offset(west)
        })
        .await
        .unwrap();
        assert_eq!(past.days.iter().map(|day| day.exhausted).sum::<u32>(), 2);
    }

    #[tokio::test]
    async fn a_missing_reading_ends_the_forecast_but_keeps_the_history() {
        use core_domain::{Known, UnknownReason, Validity};

        let f = Fixture::new().await;
        let id = f.add("manual", "A", &[(0, 90), (30, 60), (60, 30)]).await;
        let now = NOW + Duration::minutes(61);
        let old = f.db.latest_measurements().await.unwrap().remove(0);
        let missing = QuotaMeasurement::new(
            id,
            old.window().clone(),
            Known::Unknown(UnknownReason::NotReported),
            *old.reset(),
            old.source(),
            Validity::new(now, now + Duration::HOUR).unwrap(),
        )
        .unwrap();
        f.db.record_success(id, &[missing], now, None)
            .await
            .unwrap();
        let all = limits(&f.db, id, now).await.unwrap();
        let past = history(&f.db, id, &old.window().key, now, OffsetDateTime::from)
            .await
            .unwrap();
        assert_eq!(past.days[0].used, Some(70.0));
        assert_eq!(all[0].projection, ProjectionView::Unknown);
    }

    #[tokio::test]
    async fn a_shared_limit_is_listed_once_in_each_account() {
        let f = Fixture::new().await;
        let mut ids = Vec::new();
        for alias in ["A", "B"] {
            let id = f.add("manual", alias, &[(0, 40)]).await;
            let own = f.db.latest_measurements().await.unwrap();
            let m = own.iter().find(|m| m.account_id() == id).unwrap();
            let mut window = m.window().clone();
            window.pool = Some(PoolId::new("shared").unwrap());
            let shared = QuotaMeasurement::new(
                id,
                window,
                m.last_reading().clone(),
                *m.reset(),
                m.source(),
                m.validity(),
            );
            let shared = [shared.unwrap()];
            f.db.record_success(id, &shared, NOW, None).await.unwrap();
            ids.push(id);
        }
        for id in ids {
            let own = limits(&f.db, id, NOW).await.unwrap();
            assert_eq!(own.len(), 1);
            assert_eq!(own[0].account, id.to_string());
        }
    }

    #[tokio::test]
    async fn an_export_has_no_names_and_replaces_no_file() {
        let f = Fixture::new().await;
        f.add("gemini-web", "someone@example.com", &[(0, 40)]).await;
        f.add("gemini-web", "B", &[(0, 0)]).await;
        f.add("other", "C", &[(0, 10)]).await;
        let rows = rows(&f.db).await.unwrap();
        let mut accounts: Vec<_> = rows.iter().map(|r| r.account.as_str()).collect();
        accounts.sort_unstable();
        assert_eq!(accounts, ["Gemini 1", "Gemini 2", "Other 1"]);
        let text = to_csv(&rows);
        assert!(
            !text.contains("example") && text.contains(",1970-01-01,100,1\r\n"),
            "{text}"
        );

        let dir = tempfile::tempdir().unwrap();
        let write = |text| write_new(dir.path(), "argos", "csv", text).unwrap();
        let (first, second) = (write("1"), write("2"));
        assert_eq!(std::fs::read_to_string(first).unwrap(), "1");
        assert!(second.ends_with("argos-2.csv"));
    }

    #[test]
    fn a_spreadsheet_never_sees_a_formula() {
        assert_eq!(csv_text("=1+1"), "\"'=1+1\"");
        assert_eq!(csv_text("a\"b,c"), "\"a\"\"b,c\"");
    }

    #[test]
    fn a_price_needs_its_currency() {
        let view = |price_minor, currency: Option<&str>, renews_on: Option<&str>| {
            Subscription::try_from(SubscriptionView {
                plan: Some(" Plus ".into()),
                kind: PlanKindView::Paid,
                price_minor,
                currency: currency.map(Into::into),
                billing: BillingView::Monthly,
                renews_on: renews_on.map(Into::into),
            })
        };
        let plan = view(Some(2000), Some("USD"), Some("2027-01-31")).unwrap();
        assert_eq!(plan.plan.as_deref(), Some("Plus"));
        assert_eq!(SubscriptionView::from(plan).price_minor, Some(2000));
        assert!(view(None, Some("USD"), None).unwrap().price.is_none());
        assert!(view(Some(1), None, None).is_err() && view(Some(1), Some("usd"), None).is_err());
        assert!(view(None, None, Some("tomorrow")).is_err());
    }
}
