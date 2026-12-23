//! History, recommendation, plans and export. Everything comes from the local file; nothing asks a provider.

use std::{
    collections::HashMap,
    fs::File,
    io::Write,
    path::{Path, PathBuf},
};

use app_core::{
    Account, AccountRepository, AccountRule, Billing, Candidate, HistoryRepository, PlanKind,
    PlanRepository, Price, Projection, QuotaRepository, Reason, Sample, SettingsRepository,
    Skipped, StoreError, Subscription, advise, parse_day, project, use_by_day, use_by_hour,
};
use core_domain::{
    AccountId, ProviderId, QuotaMeasurement, Scope, WindowKey, count_shared_once, summarize,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use time::{Duration, OffsetDateTime, UtcDateTime, UtcOffset};

use crate::{
    accounts::{core, parse_id},
    ipc::CommandError,
    overview::{WindowName, group, milliseconds, name, percent, provider_name},
    state::{Storage, announce},
};

/// Preferred provider for each task.
const SETTING: &str = "advisor";
/// Period of the figures that summarise a limit.
const SUMMARY: Duration = Duration::days(30);
/// Oldest day that a chart shows.
const HISTORY: Duration = Duration::days(366);
/// The detailed values are kept for this long.
const DETAIL: Duration = Duration::days(90);
/// Longer than the longest limit.
const PERIOD: Duration = Duration::days(32);

/// What the user is going to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Task {
    General,
    Planning,
    Implementation,
    CodeReview,
    Debugging,
    Research,
}

/// The preferred provider of a task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(deny_unknown_fields)]
pub(crate) struct Preference {
    task: Task,
    provider: String,
}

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
    /// Highest percentage used in the last 30 days.
    peak: Option<f64>,
    /// Times that it was used up in the last 30 days.
    exhausted: u32,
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
    Lasts,
    RunsOut {
        #[cfg_attr(test, ts(type = "number"))]
        from: i64,
        /// `null` when a slow rate lasts until the reset.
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

/// Which account to use, and why.
#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct AdviceView {
    /// The best account of each provider, best first.
    best: Vec<ChoiceView>,
    reasons: Vec<ReasonView>,
    skipped: Vec<SkippedView>,
    /// Model groups that some limit is only for.
    groups: Vec<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChoiceView {
    account: String,
    left: Option<f64>,
    #[cfg_attr(test, ts(type = "number | null"))]
    resets_at: Option<i64>,
}

#[derive(Debug, PartialEq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct SkippedView {
    account: String,
    why: SkippedReason,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SkippedReason {
    Paused,
    Unknown,
    Exhausted,
    Reserved,
    /// None of its limits is for the chosen model group.
    OtherModel,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ReasonView {
    Preferred,
    Priority,
    Recent,
    Lasts,
    MoreLeft,
    SoonerReset,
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
    reserve: u8,
    priority: u8,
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
            Projection::Lasts => Self::Lasts,
            Projection::RunsOut { from, to } => Self::RunsOut {
                from: milliseconds(from),
                to: to.map(milliseconds),
            },
        }
    }
}

impl From<Reason> for ReasonView {
    fn from(reason: Reason) -> Self {
        match reason {
            Reason::Preferred => Self::Preferred,
            Reason::Priority => Self::Priority,
            Reason::Recent => Self::Recent,
            Reason::Lasts => Self::Lasts,
            Reason::MoreLeft => Self::MoreLeft,
            Reason::SoonerReset => Self::SoonerReset,
        }
    }
}

impl From<Skipped> for SkippedReason {
    fn from(why: Skipped) -> Self {
        match why {
            Skipped::Paused => Self::Paused,
            Skipped::Unknown => Self::Unknown,
            Skipped::Exhausted => Self::Exhausted,
            Skipped::Reserved => Self::Reserved,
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

async fn limits<S>(database: &S, now: UtcDateTime) -> Result<Vec<LimitView>, StoreError>
where
    S: HistoryRepository + QuotaRepository,
{
    let days = database
        .daily_use(now.saturating_sub(SUMMARY).date())
        .await?;
    let mut views = Vec::new();
    // A limit that several accounts share is one limit.
    for m in count_shared_once(database.latest_measurements().await?) {
        let own = || {
            days.iter()
                .filter(|d| d.account_id == m.account_id() && d.window == m.window().key)
        };
        views.push(LimitView {
            account: m.account_id().to_string(),
            window: m.window().key.as_str().to_owned(),
            name: name(&m),
            group: group(&m),
            peak: own().filter_map(|d| d.used).max().map(percent),
            exhausted: own().map(|d| d.exhausted).sum(),
            projection: project(&recent_samples(database, &m, now).await?, now).into(),
        });
    }
    Ok(views)
}

/// Returns every limit with a summary of its last 30 days.
#[tauri::command]
pub(crate) async fn list_limits(
    storage: State<'_, Storage>,
) -> Result<Vec<LimitView>, CommandError> {
    Ok(limits(&core(&storage)?.database, UtcDateTime::now()).await?)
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
    let days = database
        .daily_use(now.saturating_sub(HISTORY).date())
        .await?;
    let samples = database
        .samples(id, window, now.saturating_sub(DETAIL))
        .await?;
    // Older days are only stored in UTC. Nobody looks for an hour that far back.
    let detailed = local(now.saturating_sub(DETAIL)).date();
    let older = days
        .into_iter()
        .filter(|d| d.account_id == id && d.window == *window && d.day <= detailed)
        .map(|d| (d.day, d.used, d.exhausted));
    let recent = use_by_day(&samples, |at| local(at).date())
        .into_iter()
        .filter(|(day, _)| *day > detailed)
        .map(|(day, (used, exhausted))| (day, Some(used), exhausted));
    Ok(HistoryView {
        days: older
            .chain(recent)
            .map(|(day, used, exhausted)| DayView {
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

async fn preferences(settings: &impl SettingsRepository) -> Result<Vec<Preference>, StoreError> {
    let text = settings.setting(SETTING).await?;
    Ok(text
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default())
}

/// Recommends an account for a task. It only orders what is already known.
#[tauri::command]
pub(crate) async fn recommend(
    storage: State<'_, Storage>,
    task: Task,
    group: Option<String>,
) -> Result<AdviceView, CommandError> {
    let database = &core(&storage)?.database;
    Ok(advice(database, task, group, UtcDateTime::now()).await?)
}

async fn advice<S>(
    database: &S,
    task: Task,
    wanted: Option<String>,
    now: UtcDateTime,
) -> Result<AdviceView, StoreError>
where
    S: AccountRepository
        + HistoryRepository
        + PlanRepository
        + QuotaRepository
        + SettingsRepository,
{
    let measurements = database.latest_measurements().await?;
    let mut groups: Vec<_> = measurements.iter().filter_map(group).collect();
    groups.sort();
    groups.dedup();
    let rules: HashMap<_, _> = database.rules().await?.into_iter().collect();
    let mut candidates = Vec::new();
    let mut other_model = Vec::new();
    for account in database.list_accounts().await? {
        let fits = |m: &&QuotaMeasurement| match (&wanted, &m.window().scope) {
            (Some(wanted), Scope::ModelGroup(own)) => own == wanted,
            _ => true,
        };
        let own: Vec<_> = measurements
            .iter()
            .filter(|m| m.account_id() == account.id)
            .collect();
        // A limit for a whole product does not say which models it has.
        if wanted.is_some() && !own.iter().any(|m| group(m) == wanted) {
            other_model.push(account.id);
            continue;
        }
        let own: Vec<_> = own.into_iter().filter(fits).cloned().collect();
        let summary = summarize(&own, now);
        let mut runs_out = false;
        for m in own
            .iter()
            .filter(|m| Some(&m.window().key) == summary.window.as_ref())
        {
            let projection = project(&recent_samples(database, m, now).await?, now);
            runs_out |= matches!(projection, Projection::RunsOut { .. });
        }
        candidates.push(Candidate {
            account_id: account.id,
            provider: account.provider_id,
            summary,
            paused: account.paused,
            runs_out,
            rule: rules.get(&account.id).copied().unwrap_or_default(),
        });
    }
    let preferred = preferences(database)
        .await?
        .into_iter()
        .find(|p| p.task == task)
        .and_then(|p| ProviderId::new(p.provider).ok());
    let advice = advise(&candidates, preferred.as_ref());
    let choice = |id: &AccountId| {
        let candidate = candidates.iter().find(|c| c.account_id == *id)?;
        Some(ChoiceView {
            account: id.to_string(),
            left: match candidate.summary.availability {
                core_domain::Availability::Available { percent_left } => {
                    Some(percent(percent_left))
                }
                _ => None,
            },
            resets_at: candidate.summary.resets_at.map(milliseconds),
        })
    };
    let skip = |(id, why): (AccountId, SkippedReason)| SkippedView {
        account: id.to_string(),
        why,
    };
    Ok(AdviceView {
        best: advice.best.iter().filter_map(choice).collect(),
        reasons: advice.reasons.into_iter().map(Into::into).collect(),
        skipped: advice
            .skipped
            .into_iter()
            .map(|(id, why)| (id, why.into()))
            .chain(
                other_model
                    .into_iter()
                    .map(|id| (id, SkippedReason::OtherModel)),
            )
            .map(skip)
            .collect(),
        groups,
    })
}

/// Returns the preferred provider of each task.
#[tauri::command]
pub(crate) async fn get_advisor(
    storage: State<'_, Storage>,
) -> Result<Vec<Preference>, CommandError> {
    Ok(preferences(&core(&storage)?.database).await?)
}

/// Stores the preferred provider of each task.
#[tauri::command]
pub(crate) async fn set_advisor(
    storage: State<'_, Storage>,
    preferences: Vec<Preference>,
) -> Result<(), CommandError> {
    let mut seen = Vec::new();
    for preference in &preferences {
        ProviderId::new(preference.provider.clone()).map_err(|_| CommandError::NotFound)?;
        if seen.contains(&preference.task) {
            return Err(CommandError::Duplicate);
        }
        seen.push(preference.task);
    }
    let text = serde_json::to_string(&preferences).map_err(|_| CommandError::Storage)?;
    Ok(core(&storage)?.database.set_setting(SETTING, &text).await?)
}

async fn plans<S>(database: &S) -> Result<Vec<PlanView>, StoreError>
where
    S: AccountRepository + PlanRepository,
{
    let mut subscriptions: HashMap<_, _> = database.subscriptions().await?.into_iter().collect();
    let rules: HashMap<_, _> = database.rules().await?.into_iter().collect();
    let accounts = database.list_accounts().await?;
    Ok(accounts
        .into_iter()
        .map(|account| {
            let rule = rules.get(&account.id).copied().unwrap_or_default();
            PlanView {
                account: account.id.to_string(),
                subscription: subscriptions.remove(&account.id).map(Into::into),
                reserve: rule.reserve,
                priority: rule.priority,
            }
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

/// Stores how much of an account to keep and how soon to use it.
#[tauri::command]
pub(crate) async fn set_account_rule(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    reserve: u8,
    priority: u8,
) -> Result<(), CommandError> {
    let rule = AccountRule { reserve, priority };
    if !rule.is_valid() {
        return Err(CommandError::InvalidPercent);
    }
    core(&storage)?
        .database
        .set_rule(parse_id(&id)?, rule)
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
            Ok(mut file) => return file.write_all(text.as_bytes()).map(|()| path),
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
    use core_domain::{Alias, PoolId};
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
        let all = limits(&f.db, now).await.unwrap();
        assert_eq!(
            (all.len(), all[0].peak, all[0].exhausted),
            (1, Some(70.0), 0)
        );
        assert!(matches!(
            all[0].projection,
            ProjectionView::RunsOut { to: Some(_), .. }
        ));
        let window = WindowKey::new(all[0].window.clone()).unwrap();
        let past = history(&f.db, id, &window, now, OffsetDateTime::from)
            .await
            .unwrap();
        assert_eq!(past.days.len(), 1);
        assert_eq!((past.hours[0], past.hours[1]), (30.0, 30.0));
    }

    #[tokio::test]
    async fn the_advice_uses_the_rules_of_the_user() {
        let f = Fixture::new().await;
        let a = f.add("gemini-web", "A", &[(0, 40)]).await;
        let b = f.add("gemini-web", "B", &[(0, 60)]).await;
        let ask = async |group: Option<&str>| {
            advice(&f.db, Task::Research, group.map(Into::into), NOW)
                .await
                .unwrap()
        };
        let first = ask(None).await;
        assert_eq!(first.best[0].account, b.to_string());
        assert_eq!(
            (first.best[0].left, &first.reasons[..]),
            (Some(60.0), &[ReasonView::MoreLeft][..])
        );

        let rule = AccountRule {
            reserve: 60,
            priority: 1,
        };
        f.db.set_rule(b, rule).await.unwrap();
        let second = ask(None).await;
        assert_eq!(second.best[0].account, a.to_string());
        assert_eq!(second.skipped[0].why, SkippedReason::Reserved);

        // No limit says that it is for this model.
        let third = ask(Some("Gemini")).await;
        assert!(third.best.is_empty() && third.groups.is_empty());
        assert_eq!(third.skipped[1].why, SkippedReason::OtherModel);

        let c = f.add("manual", "C", &[(0, 5)]).await;
        let setting = r#"[{"task":"research","provider":"manual"}]"#;
        f.db.set_setting(SETTING, setting).await.unwrap();
        let fourth = ask(None).await;
        assert_eq!(fourth.best[0].account, c.to_string());
        assert_eq!(fourth.reasons, [ReasonView::Preferred]);
        f.db.set_setting(SETTING, "damaged").await.unwrap();
        assert_eq!(preferences(&f.db).await.unwrap(), []);
    }

    #[tokio::test]
    async fn an_account_that_runs_out_goes_after_one_that_lasts() {
        let f = Fixture::new().await;
        let falling = [(0, 90), (30, 60), (60, 30)];
        f.add("gemini-web", "A", &falling).await;
        let calm = f.add("manual", "B", &[(60, 20)]).await;
        let now = NOW + Duration::minutes(60);
        let advice = advice(&f.db, Task::General, None, now).await.unwrap();
        assert_eq!(advice.best[0].account, calm.to_string());
        assert_eq!(advice.reasons, [ReasonView::Lasts]);
    }

    #[tokio::test]
    async fn a_shared_limit_is_listed_once() {
        let f = Fixture::new().await;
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
        }
        assert_eq!(limits(&f.db, NOW).await.unwrap().len(), 1);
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
