//! Alerts: finds them, keeps them for the overview, and shows Windows notifications.

use std::{collections::HashMap, time::Duration};

use app_core::{
    Account, AccountRepository, Alert, AlertKind, AlertRepository, AlertRules, QuietHours,
    QuotaRepository, SettingsRepository, StoreError, SyncStatus, THRESHOLDS, find_alerts,
    is_current,
};
use core_domain::{AccountId, QuotaMeasurement, count_shared_once};
use serde::{Deserialize, Serialize};
use storage::Database;
use tauri::{AppHandle, Manager, State};
use time::{OffsetDateTime, UtcDateTime};
use tokio::sync::watch::Receiver;

use crate::{
    ipc::{self, CommandError},
    overview::{AlertView, Measurements, WindowName, by_account, name, provider_name},
    shell,
    state::{Storage, announce},
    texts::{self, Notice},
};

const SETTING: &str = "alerts";
/// A reset is only the passing of time.
const TICK: Duration = Duration::from_secs(60);
/// Longer than the longest limit.
const MEMORY: time::Duration = time::Duration::days(40);
/// Lines that a notification shows.
const LINES: usize = 3;

/// What the user wants to be told.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(deny_unknown_fields)]
pub(crate) struct AlertSettings {
    /// Windows notifications. The overview shows the alerts anyway.
    notify: bool,
    thresholds: Vec<u8>,
    resets: bool,
    problems: bool,
    quiet: Option<Quiet>,
}

/// Quiet hours, in minutes since midnight.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(deny_unknown_fields)]
pub(crate) struct Quiet {
    from: u16,
    to: u16,
}

impl Default for AlertSettings {
    fn default() -> Self {
        Self {
            notify: true,
            thresholds: THRESHOLDS.to_vec(),
            resets: true,
            problems: true,
            quiet: None,
        }
    }
}

impl AlertSettings {
    fn is_valid(&self) -> bool {
        let day = |minute| minute < 24 * 60;
        self.thresholds.iter().all(|t| THRESHOLDS.contains(t))
            && self.thresholds.len() <= THRESHOLDS.len()
            && self.quiet.is_none_or(|q| day(q.from) && day(q.to))
    }

    fn rules(&self) -> AlertRules {
        AlertRules {
            thresholds: self.thresholds.clone(),
            resets: self.resets,
            problems: self.problems,
        }
    }

    fn is_quiet(&self, minute: u16) -> bool {
        self.quiet
            .is_some_and(|Quiet { from, to }| QuietHours { from, to }.contains(minute))
    }
}

/// Reads the settings. A missing or damaged value is the default one.
async fn load(settings: &impl SettingsRepository) -> Result<AlertSettings, StoreError> {
    let text = settings.setting(SETTING).await?;
    Ok(text
        .and_then(|text| serde_json::from_str::<AlertSettings>(&text).ok())
        .filter(AlertSettings::is_valid)
        .unwrap_or_default())
}

/// Returns what the user wants to be told.
#[tauri::command]
pub(crate) async fn get_alert_settings(
    storage: State<'_, Storage>,
) -> Result<AlertSettings, CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    Ok(load(&core.database).await?)
}

/// Stores what the user wants to be told.
#[tauri::command]
pub(crate) async fn set_alert_settings(
    storage: State<'_, Storage>,
    settings: AlertSettings,
) -> Result<(), CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    if !settings.is_valid() {
        return Err(CommandError::InvalidTime);
    }
    let text = serde_json::to_string(&settings).map_err(|_| CommandError::Storage)?;
    Ok(core.database.set_setting(SETTING, &text).await?)
}

/// Hides the alerts that the overview shows.
#[tauri::command]
pub(crate) async fn dismiss_alerts(
    app: AppHandle,
    storage: State<'_, Storage>,
) -> Result<(), CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    core.database.dismiss_alerts(UtcDateTime::now()).await?;
    announce(&app);
    Ok(())
}

/// Marks one alert as read, or all of them without `id`. They stay in the overview.
#[tauri::command]
pub(crate) async fn read_alerts(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: Option<String>,
) -> Result<(), CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    core.database
        .read_alerts(id.as_deref(), UtcDateTime::now())
        .await?;
    announce(&app);
    Ok(())
}

/// The alerts that the user did not dismiss and that are still true, newest first.
pub(crate) async fn pending(
    database: &impl AlertRepository,
    now: UtcDateTime,
    measurements: &Measurements,
    statuses: &HashMap<AccountId, SyncStatus>,
) -> Result<Vec<AlertView>, StoreError> {
    let mut views = Vec::new();
    for alert in database.alerts_since(now.saturating_sub(MEMORY)).await? {
        if alert.seen {
            continue;
        }
        let status = statuses.get(&alert.account_id).copied().unwrap_or_default();
        if is_current(&alert, &status, now)
            // Reaching 90% makes the alert about 50% old.
            && !views.iter().any(|v: &AlertView| v.replaces(&alert))
        {
            views.push(AlertView::new(&alert, limit(&alert, measurements)));
        }
    }
    Ok(views)
}

fn limit<'a>(alert: &Alert, all: &'a Measurements) -> Option<&'a QuotaMeasurement> {
    let key = alert.window.as_ref()?;
    all.get(&alert.account_id)?
        .iter()
        .find(|m| &m.window().key == key)
}

/// Looks for news after each change and once a minute.
pub(crate) async fn watch(app: AppHandle, database: Database, mut changes: Receiver<u64>) {
    while next_check(&mut changes).await {
        // Nobody can do anything about a failure here. It is tried again in a minute.
        let _ = tell(&app, &database).await;
    }
}

/// Waits until it is time to look again. `false` means there will be no more changes.
async fn next_check(changes: &mut Receiver<u64>) -> bool {
    tokio::select! {
        result = changes.changed() => result.is_ok(),
        () = tokio::time::sleep(TICK) => true,
    }
}

async fn tell(app: &AppHandle, database: &Database) -> Result<(), StoreError> {
    if !app
        .state::<Storage>()
        .core
        .as_ref()
        .is_ok_and(|core| !core.engine.is_paused())
    {
        return Ok(());
    }
    let settings = load(database).await?;
    let News {
        alerts: new,
        accounts,
        measurements,
    } = find_new(database, &settings.rules(), UtcDateTime::now()).await?;
    if new.is_empty() {
        return Ok(());
    }
    announce(app);
    let local = OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc());
    let minute = u16::from(local.hour()) * 60 + u16::from(local.minute());
    if !settings.notify || settings.is_quiet(minute) {
        return Ok(());
    }
    let chosen = ipc::current_preferences(&app.state::<Storage>()).await;
    let Ok(texts) = texts::load(ipc::locale(chosen)) else {
        return Ok(());
    };
    let lines: Vec<_> = new
        .iter()
        .filter_map(|alert| {
            let account = accounts.get(&alert.account_id)?;
            Some((
                title(account, &texts.provider.other),
                sentence(&texts.notice, alert, limit(alert, &measurements)),
            ))
        })
        .collect();
    if let Some((title, body)) = message(&texts.notice, &lines) {
        show(app, &title, &body, only_account(&new));
    }
    Ok(())
}

struct News {
    alerts: Vec<Alert>,
    accounts: HashMap<AccountId, Account>,
    measurements: Measurements,
}

/// Keep the data that triggered each alert for its notification.
async fn find_new(
    database: &Database,
    rules: &AlertRules,
    now: UtcDateTime,
) -> Result<News, StoreError> {
    let previous = database.alerts_since(now.saturating_sub(MEMORY)).await?;
    let measurements = by_account(count_shared_once(database.latest_measurements().await?));
    let statuses = database.sync_statuses().await?;
    let mut accounts = HashMap::new();
    let mut found = Vec::new();
    for account in database.list_accounts().await? {
        if account.paused {
            continue;
        }
        let own = measurements.get(&account.id).map_or(&[][..], Vec::as_slice);
        let status = statuses.get(&account.id).copied().unwrap_or_default();
        found.extend(find_alerts(rules, account.id, own, &status, &previous, now));
        accounts.insert(account.id, account);
    }
    if !found.is_empty() {
        database.record_alerts(&found).await?;
        database.prune_alerts(now.saturating_sub(MEMORY)).await?;
    }
    found.retain(|alert| !alert.seen);
    Ok(News {
        alerts: found,
        accounts,
        measurements,
    })
}

fn title(account: &Account, other: &str) -> String {
    let provider = provider_name(account.provider_id.as_str()).unwrap_or(other);
    format!("{provider} · {}", account.alias.as_str())
}

/// One notification for everything. One alert has its account as title; several have it in each line.
fn message(texts: &Notice, lines: &[(String, String)]) -> Option<(String, String)> {
    match lines {
        [] => None,
        [(title, body)] => Some((title.clone(), body.clone())),
        _ => {
            let mut body: Vec<_> = lines
                .iter()
                .take(LINES)
                .map(|(title, body)| format!("{title}: {body}"))
                .collect();
            if lines.len() > LINES {
                let more = (lines.len() - LINES).to_string();
                body.push(texts.more.replace("{{count}}", &more));
            }
            let title = texts.several.replace("{{count}}", &lines.len().to_string());
            Some((title, body.join("\n")))
        }
    }
}

fn sentence(texts: &Notice, alert: &Alert, limit: Option<&QuotaMeasurement>) -> String {
    let limit = limit.map_or_else(String::new, |m| limit_name(texts, m));
    let text = match alert.kind {
        AlertKind::Used(100) => &texts.exhausted,
        AlertKind::Used(_) | AlertKind::Low => &texts.used,
        AlertKind::Reset => &texts.reset,
        AlertKind::SignedOut => &texts.signed_out,
        AlertKind::Failing => &texts.failing,
    };
    let percent = match alert.kind {
        // The rest of the app shows what is left.
        AlertKind::Used(percent) => 100_u8.saturating_sub(percent).to_string(),
        _ => String::new(),
    };
    text.replace("{{percent}}", &percent)
        .replace("{{limit}}", &limit)
}

fn limit_name(texts: &Notice, m: &QuotaMeasurement) -> String {
    let limit = match name(m) {
        WindowName::Rolling { minutes } if minutes % 60 == 0 => texts
            .limit
            .hours
            .replace("{{hours}}", &(minutes / 60).to_string()),
        WindowName::Rolling { minutes } => texts
            .limit
            .minutes
            .replace("{{minutes}}", &minutes.to_string()),
        WindowName::Weekly => texts.limit.weekly.clone(),
        WindowName::Monthly => texts.limit.monthly.clone(),
        WindowName::Other { label } => texts.limit.other.replace("{{label}}", &label),
    };
    match crate::overview::group(m) {
        Some(group) => format!("{limit} ({group})"),
        None => limit,
    }
}

/// The account to open, when all the news are about the same one.
fn only_account(alerts: &[Alert]) -> Option<AccountId> {
    let id = alerts.first()?.account_id;
    alerts
        .iter()
        .all(|alert| alert.account_id == id)
        .then_some(id)
}

/// Shows a Windows notification. A click opens the app, on `account` if there is one. Windows knows the app by the shortcut that the
/// installer makes, so a copy without installer only shows the alerts in its own windows.
fn show(app: &AppHandle, title: &str, body: &str, account: Option<AccountId>) {
    use tauri_winrt_notification::Toast;

    let handle = app.clone();
    let _ = Toast::new(&app.config().identifier)
        .title(title)
        .text1(body)
        .on_activated(move |_| {
            let handle = handle.clone();
            // The dashboard cannot be created on the thread of the notification.
            tauri::async_runtime::spawn(async move {
                let account = account.map(|id| id.to_string());
                let _ = shell::open_dashboard_on(&handle, account);
            });
            Ok(())
        })
        .show();
}

#[cfg(test)]
mod tests {
    use app_core::{ManualEntry, ManualWindow, SyncErrorKind, manual_measurements};
    use core_domain::{
        AccountId, Alias, Amount, Amounts, Known, ProviderId, QuotaWindow, Reading, Reset,
        ResetPrecision, Scope, SourceClass, Unit, Validity, WindowKey, WindowKind,
    };

    use super::*;
    use crate::preferences::Locale;

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    async fn database(dir: &tempfile::TempDir) -> Database {
        Database::open(&dir.path().join("a.sqlite"), dir.path(), NOW)
            .await
            .unwrap()
    }

    fn account() -> Account {
        Account {
            id: AccountId::new(uuid::Uuid::new_v4()),
            provider_id: ProviderId::new("gemini-web").unwrap(),
            alias: Alias::new("Mine").unwrap(),
            color: "none".into(),
            secret_ref: None,
            identity_hash: None,
            paused: false,
            created_at: NOW,
        }
    }

    fn measurement_with_left(account_id: AccountId, percent_left: u8) -> QuotaMeasurement {
        let used = Amount::from_f64(f64::from(100 - percent_left)).unwrap();
        let reading = Reading::new(
            Unit::Percent,
            Amounts {
                used: Some(used),
                ..Amounts::default()
            },
        )
        .unwrap();
        let window = QuotaWindow {
            key: WindowKey::new("gemini-web/300").unwrap(),
            kind: WindowKind::Rolling { minutes: 300 },
            scope: Scope::Product,
            unit: Unit::Percent,
            pool: None,
        };
        QuotaMeasurement::new(
            account_id,
            window,
            Known::Known(reading),
            Known::Known(Reset {
                at: NOW + time::Duration::hours(4),
                precision: ResetPrecision::Exact,
            }),
            SourceClass::Official,
            Validity::new(NOW, NOW + time::Duration::minutes(45)).unwrap(),
        )
        .unwrap()
    }

    #[tokio::test]
    async fn a_drop_from_55_to_35_percent_left_is_told_once_immediately() {
        let dir = tempfile::tempdir().unwrap();
        let db = database(&dir).await;
        let own = account();
        db.add_account(&own).await.unwrap();
        let rules = AlertSettings::default().rules();
        let (signal, mut changes) = tokio::sync::watch::channel(0_u64);
        let mut told = Vec::new();
        for (seq, left) in [55_u8, 35, 35].into_iter().enumerate() {
            db.record_success(own.id, &[measurement_with_left(own.id, left)], NOW, None)
                .await
                .unwrap();
            signal.send_replace(u64::try_from(seq).unwrap() + 1);
            tokio::select! {
                biased;
                ready = next_check(&mut changes) => assert!(ready),
                () = std::future::ready(()) => {
                    panic!("next_check waited instead of reacting to an available change")
                }
            }
            let kinds: Vec<_> = find_new(&db, &rules, NOW)
                .await
                .unwrap()
                .alerts
                .into_iter()
                .map(|alert| alert.kind)
                .collect();
            told.push(kinds);
        }
        assert_eq!(
            told,
            [
                Vec::<AlertKind>::new(),
                vec![AlertKind::Used(50)],
                Vec::new()
            ]
        );
        assert_eq!(db.alerts_since(NOW).await.unwrap().len(), 1);
        db.close().await;
    }

    #[tokio::test]
    async fn an_alert_is_told_once_shown_until_dismissed_and_deleted_with_its_account() {
        let dir = tempfile::tempdir().unwrap();
        let db = database(&dir).await;
        let account = account();
        db.add_account(&account).await.unwrap();
        db.record_failure(account.id, SyncErrorKind::AuthExpired, NOW, None)
            .await
            .unwrap();
        let rules = AlertSettings::default().rules();
        let new = find_new(&db, &rules, NOW).await.unwrap().alerts;
        assert_eq!(new.len(), 1);
        assert_eq!(find_new(&db, &rules, NOW).await.unwrap().alerts.len(), 0);
        let overview = || crate::overview::read(&db, false, NOW);
        assert_eq!(overview().await.unwrap().alerts.len(), 1);
        db.read_alerts(None, NOW).await.unwrap();
        assert!(overview().await.unwrap().alerts[0].read);
        db.dismiss_alerts(NOW).await.unwrap();
        assert_eq!(overview().await.unwrap().alerts.len(), 0);
        assert_eq!(find_new(&db, &rules, NOW).await.unwrap().alerts.len(), 0);
        db.delete_account(account.id).await.unwrap();
        assert_eq!(db.alerts_since(NOW).await.unwrap().len(), 0);
        db.close().await;
    }

    #[tokio::test]
    async fn a_typed_value_only_prepares_the_news_of_its_reset() {
        let dir = tempfile::tempdir().unwrap();
        let db = database(&dir).await;
        let own = account();
        db.add_account(&own).await.unwrap();
        let end = NOW + time::Duration::hours(4);
        let entry = ManualEntry {
            window: ManualWindow::FiveHours,
            percent_left: 0,
            resets_at: Some(end),
        };
        let all = manual_measurements(own.id, &[entry], NOW).unwrap();
        db.record_success(own.id, &all, NOW, None).await.unwrap();
        let rules = AlertSettings::default().rules();
        assert_eq!(find_new(&db, &rules, NOW).await.unwrap().alerts.len(), 0);
        let news = find_new(&db, &rules, end).await.unwrap();
        let new = news.alerts;
        assert_eq!(new[0].kind, AlertKind::Reset);
        assert_eq!(limit(&new[0], &news.measurements), all.first());
        assert_eq!(news.accounts.get(&own.id), Some(&own));
        for locale in [Locale::En, Locale::Es] {
            let texts = texts::load(locale).unwrap().notice;
            let text = sentence(&texts, &new[0], all.first());
            assert!(text.contains('5') && !text.contains("{{"), "{text}");
        }
        db.close().await;
    }

    #[test]
    fn a_notification_about_one_account_opens_it() {
        let (one, other) = (account().id, account().id);
        let alert = |account_id| Alert {
            account_id,
            window: None,
            kind: AlertKind::SignedOut,
            cycle_ends_at: None,
            raised_at: NOW,
            seen: false,
            read: false,
        };
        assert_eq!(only_account(&[alert(one)]), Some(one));
        assert_eq!(only_account(&[alert(one), alert(one)]), Some(one));
        assert_eq!(only_account(&[alert(one), alert(other)]), None);
        assert_eq!(only_account(&[]), None);
    }

    #[test]
    fn several_alerts_share_one_notification() {
        let texts = texts::load(Locale::En).unwrap().notice;
        let line = |n: usize| (format!("A{n}"), "x".to_owned());
        assert_eq!(message(&texts, &[]), None);
        let one = message(&texts, &[line(1)]).unwrap();
        assert_eq!((one.0.as_str(), one.1.as_str()), ("A1", "x"));
        let five: Vec<_> = (1..=5).map(line).collect();
        let (title, body) = message(&texts, &five).unwrap();
        assert!(title.contains('5'));
        assert_eq!(body.lines().count(), LINES + 1);
        assert!(body.starts_with("A1: x\n") && body.contains('2'));
    }

    #[test]
    fn settings_are_checked() {
        let check = |text: &str| {
            serde_json::from_str::<AlertSettings>(text).is_ok_and(|settings| settings.is_valid())
        };
        let with = |thresholds: &str, quiet: &str| {
            format!(
                r#"{{"notify":true,"thresholds":{thresholds},"resets":true,"problems":true,"quiet":{quiet}}}"#
            )
        };
        assert!(check(&with("[50,100]", r#"{"from":1320,"to":480}"#)));
        assert!(check(&with("[]", "null")));
        assert!(!check(&with("[51]", "null")));
        assert!(!check(&with("[50]", r#"{"from":1440,"to":0}"#)));
        assert!(!check("{}"));
    }
}
