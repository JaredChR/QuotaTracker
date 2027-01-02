//! Reduced quota snapshot for the phone companion.
//!
//! Only public provider names and the numeric state of each limit leave the app. Account names and
//! model groups are copied only when the caller explicitly asks to share names; identifiers,
//! secrets, plans and any other provider text never leave here.

use std::collections::HashMap;

use app_core::{AccountRepository, QuotaRepository, StoreError};
use core_domain::{
    QuotaMeasurement, ResetPrecision, Scope, SourceClass, UnknownReason, WindowKind,
    count_shared_once,
};
use serde::Serialize;
use time::UtcDateTime;

use crate::overview::{SourceView, group, milliseconds, percent, provider_name};

/// Builds the JSON that the phone reads. Times are Unix milliseconds.
pub(crate) async fn snapshot(
    database: &storage::Database,
    paused: bool,
    now: UtcDateTime,
    share_names: bool,
) -> Result<Vec<u8>, StoreError> {
    let all = database.latest_measurements().await?;
    let statuses = database.sync_statuses().await?;
    let accounts = database.list_accounts().await?;

    let mut measurements: HashMap<_, Vec<QuotaMeasurement>> = HashMap::new();
    for m in all {
        measurements.entry(m.account_id()).or_default().push(m);
    }

    let mut ordinals: HashMap<&'static str, u32> = HashMap::new();
    let mut views = Vec::with_capacity(accounts.len());
    for account in accounts {
        let provider = provider_name(account.provider_id.as_str()).unwrap_or("Other");
        let ordinal = ordinals.entry(provider).or_insert(0);
        *ordinal += 1;
        let status = statuses.get(&account.id).copied().unwrap_or_default();
        views.push(AccountSnapshot {
            provider: provider.to_owned(),
            number: *ordinal,
            alias: share_names.then(|| account.alias.as_str().to_owned()),
            paused: account.paused,
            failed: status.error.is_some(),
            windows: window_views(
                measurements.remove(&account.id).unwrap_or_default(),
                now,
                share_names,
            ),
        });
    }

    let document = Snapshot {
        generated_at: milliseconds(now),
        paused,
        accounts: views,
    };
    serde_json::to_vec(&document).map_err(|_| StoreError::Unavailable)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    generated_at: i64,
    paused: bool,
    accounts: Vec<AccountSnapshot>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AccountSnapshot {
    provider: String,
    number: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    alias: Option<String>,
    paused: bool,
    failed: bool,
    windows: Vec<WindowSnapshot>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowSnapshot {
    kind: WindowKindView,
    minutes: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model_group: Option<String>,
    left: Option<f64>,
    observed_at: i64,
    stale_after: i64,
    reset_at: Option<i64>,
    approximate: bool,
    partial: bool,
    not_started: bool,
    source: SourceView,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum WindowKindView {
    Rolling,
    Weekly,
    Monthly,
    Other,
}

fn window_views(
    own: Vec<QuotaMeasurement>,
    now: UtcDateTime,
    share_names: bool,
) -> Vec<WindowSnapshot> {
    count_shared_once(own)
        .iter()
        .map(|m| window_view(m, now, share_names))
        .collect()
}

fn window_view(m: &QuotaMeasurement, now: UtcDateTime, share_names: bool) -> WindowSnapshot {
    let (kind, minutes) = match m.window().kind {
        WindowKind::Rolling { minutes } => (WindowKindView::Rolling, Some(minutes)),
        WindowKind::Weekly => (WindowKindView::Weekly, None),
        WindowKind::Monthly => (WindowKindView::Monthly, None),
        WindowKind::Other => (WindowKindView::Other, None),
    };
    let left = m.current(now).and_then(|reading| {
        if reading.is_exhausted() {
            Some(0.0)
        } else {
            reading.percent_left().map(percent)
        }
    });
    let reset = m.reset().known();
    WindowSnapshot {
        kind,
        minutes,
        model_group: if share_names { group(m) } else { None },
        left,
        observed_at: milliseconds(m.validity().observed_at()),
        stale_after: milliseconds(m.validity().stale_after()),
        reset_at: reset.map(|reset| milliseconds(reset.at)),
        approximate: reset.is_some_and(|reset| reset.precision == ResetPrecision::Approximate),
        partial: matches!(m.window().scope, Scope::ModelGroup(_)),
        not_started: m.reset().unknown_reason() == Some(UnknownReason::WindowNotStarted),
        source: match m.source() {
            SourceClass::Official => SourceView::Official,
            SourceClass::Local => SourceView::Local,
            SourceClass::Estimated => SourceView::Estimated,
            SourceClass::Manual => SourceView::Manual,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use app_core::{Account, AccountChanges, SyncErrorKind};
    use core_domain::SourceClass::{Estimated, Local, Manual, Official};
    use core_domain::WindowKind::{Monthly, Other, Rolling, Weekly};
    use core_domain::{
        AccountId, Alias, Amount, Amounts, Known, PoolId, ProviderId, QuotaWindow, Reading, Reset,
        Unit, Validity, WindowKey,
    };
    use serde_json::{Value, json};
    use storage::Database;
    use tempfile::TempDir;
    use time::Duration;

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    fn h(hours: i64) -> UtcDateTime {
        NOW + Duration::hours(hours)
    }
    fn s(seconds: i64) -> UtcDateTime {
        NOW + Duration::seconds(seconds)
    }
    fn parse(bytes: &[u8]) -> Value {
        serde_json::from_slice(bytes).unwrap()
    }
    fn unknown<T>() -> Known<T> {
        Known::Unknown(UnknownReason::NotReported)
    }

    async fn open() -> (TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("a.sqlite"), dir.path(), NOW)
            .await
            .unwrap();
        (dir, db)
    }

    async fn add(db: &Database, provider: &str, alias: &str, paused: bool, at: i64) -> Account {
        let account = Account {
            id: AccountId::new(uuid::Uuid::new_v4()),
            provider_id: ProviderId::new(provider).unwrap(),
            alias: Alias::new(alias).unwrap(),
            color: "none".into(),
            secret_ref: None,
            identity_hash: None,
            paused,
            created_at: s(at),
        };
        db.add_account(&account).await.unwrap();
        account
    }

    fn pct(left: u8) -> Known<Reading> {
        let remaining = Amount::from_f64(f64::from(left)).unwrap();
        let amounts = Amounts {
            remaining: Some(remaining),
            ..Amounts::default()
        };
        Known::Known(Reading::new(Unit::Percent, amounts).unwrap())
    }

    fn reset(at: UtcDateTime, approx: bool) -> Known<Reset> {
        let precision = if approx {
            ResetPrecision::Approximate
        } else {
            ResetPrecision::Exact
        };
        Known::Known(Reset { at, precision })
    }

    fn build(
        account: AccountId,
        window: QuotaWindow,
        reading: Known<Reading>,
        reset: Known<Reset>,
        source: SourceClass,
    ) -> QuotaMeasurement {
        QuotaMeasurement::new(
            account,
            window,
            reading,
            reset,
            source,
            Validity::new(NOW, h(12)).unwrap(),
        )
        .unwrap()
    }

    fn measure(
        account: AccountId,
        key: &str,
        kind: WindowKind,
        reading: Known<Reading>,
        reset: Known<Reset>,
        source: SourceClass,
    ) -> QuotaMeasurement {
        let window = QuotaWindow {
            key: WindowKey::new(key).unwrap(),
            kind,
            scope: Scope::Product,
            unit: Unit::Percent,
            pool: None,
        };
        build(account, window, reading, reset, source)
    }

    fn tag(a: &Value) -> (&str, u64, bool, bool) {
        (
            a["provider"].as_str().unwrap(),
            a["number"].as_u64().unwrap(),
            a["paused"].as_bool().unwrap(),
            a["failed"].as_bool().unwrap(),
        )
    }

    #[tokio::test]
    async fn snapshot_hides_private_data_and_has_exact_shape() {
        let (dir, db) = open().await;
        let account = add(&db, "anthropic-claude", "Secret Alias", false, 0).await;
        let window = QuotaWindow {
            key: WindowKey::new("other/private-label").unwrap(),
            kind: Other,
            scope: Scope::ModelGroup("Secret Model Label".into()),
            unit: Unit::Percent,
            pool: None,
        };
        let m = build(account.id, window, pct(20), reset(h(2), false), Official);
        db.record_success(account.id, &[m], NOW, None)
            .await
            .unwrap();
        db.record_failure(account.id, SyncErrorKind::Offline, NOW, None)
            .await
            .unwrap();
        let at = h(1);
        let bytes = snapshot(&db, true, at, false).await.unwrap();
        assert_eq!(
            parse(&bytes),
            json!({
                "generatedAt": milliseconds(at), "paused": true,
                "accounts": [{
                    "provider": "Claude", "number": 1, "paused": false, "failed": true,
                    "windows": [{
                        "kind": "other", "minutes": null, "left": 20.0, "observedAt": 0,
                        "staleAfter": milliseconds(h(12)), "resetAt": milliseconds(h(2)),
                        "approximate": false, "partial": true, "notStarted": false,
                        "source": "official"
                    }]
                }]
            })
        );
        let text = std::str::from_utf8(&bytes).unwrap();
        let id = account.id.to_string();
        let secrets = [
            "Secret Alias",
            "Secret Model Label",
            "other/private-label",
            "anthropic-claude",
            "offline",
            id.as_str(),
        ];
        assert!(secrets.iter().all(|s| !text.contains(s)), "{text}");
        db.close().await;
        drop(dir);
    }

    #[tokio::test]
    async fn maps_windows_sources_ordinals_and_pause_flags() {
        let (dir, db) = open().await;
        let first = add(&db, "anthropic-claude", "a", true, 0).await;
        let second = add(&db, "anthropic-claude", "b", false, 1).await;
        add(&db, "mystery-provider", "c", false, 2).await;
        add(&db, "another-unknown", "d", true, 3).await;
        let weekly = measure(first.id, "w", Weekly, pct(10), reset(h(3), true), Estimated);
        let rolling = measure(
            first.id,
            "r",
            Rolling { minutes: 300 },
            pct(50),
            unknown(),
            Local,
        );
        db.record_success(first.id, &[weekly, rolling], NOW, None)
            .await
            .unwrap();
        let monthly = measure(second.id, "m", Monthly, pct(90), unknown(), Manual);
        db.record_success(second.id, &[monthly], NOW, None)
            .await
            .unwrap();
        let json = parse(&snapshot(&db, false, NOW, false).await.unwrap());
        let stale = milliseconds(h(12));
        let reset = milliseconds(h(3));
        let accounts = json["accounts"].as_array().unwrap();
        let labels: Vec<_> = accounts.iter().map(tag).collect();
        assert_eq!(
            labels,
            [
                ("Claude", 1, true, false),
                ("Claude", 2, false, false),
                ("Other", 1, false, false),
                ("Other", 2, true, false)
            ]
        );
        assert_eq!(json["paused"], false);
        assert_eq!(
            accounts[0]["windows"],
            json!([
                {"kind": "weekly", "minutes": null, "left": 10.0, "observedAt": 0,
                 "staleAfter": stale, "resetAt": reset, "approximate": true,
                 "partial": false, "notStarted": false, "source": "estimated"},
                {"kind": "rolling", "minutes": 300, "left": 50.0, "observedAt": 0,
                 "staleAfter": stale, "resetAt": null, "approximate": false,
                 "partial": false, "notStarted": false, "source": "local"},
            ])
        );
        assert_eq!(
            accounts[1]["windows"],
            json!([{"kind": "monthly", "minutes": null, "left": 90.0, "observedAt": 0,
                    "staleAfter": stale, "resetAt": null, "approximate": false,
                    "partial": false, "notStarted": false, "source": "manual"}])
        );
        assert_eq!(accounts[2]["windows"], json!([]));
        assert_eq!(accounts[3]["windows"], json!([]));
        db.close().await;
        drop(dir);
    }

    #[tokio::test]
    async fn shared_limits_are_counted_once_and_keep_the_most_recent() {
        let (dir, db) = open().await;
        let account = add(&db, "opencode-go", "One", false, 0).await;
        let shared = |key: &str, left: u8, observed: UtcDateTime| {
            let window = QuotaWindow {
                key: WindowKey::new(key).unwrap(),
                kind: Weekly,
                scope: Scope::Product,
                unit: Unit::Percent,
                pool: Some(PoolId::new("shared-pool").unwrap()),
            };
            QuotaMeasurement::new(
                account.id,
                window,
                pct(left),
                reset(h(7), false),
                Official,
                Validity::new(observed, h(30)).unwrap(),
            )
            .unwrap()
        };
        let older = shared("pool/old", 70, NOW);
        let newer = shared("pool/new", 30, s(10));
        db.record_success(account.id, &[older, newer], s(10), None)
            .await
            .unwrap();
        let json = parse(&snapshot(&db, false, s(60), false).await.unwrap());
        let windows = json["accounts"][0]["windows"].as_array().unwrap();
        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0]["left"], 30.0);
        assert_eq!(windows[0]["observedAt"], milliseconds(s(10)));
        db.close().await;
        drop(dir);
    }

    #[tokio::test]
    async fn unknown_and_expired_values_are_null_but_past_reset_stays() {
        let (dir, db) = open().await;
        let account = add(&db, "openai-codex", "One", false, 0).await;
        let unknown = measure(
            account.id,
            "u",
            Rolling { minutes: 300 },
            unknown(),
            Known::Unknown(UnknownReason::WindowNotStarted),
            Official,
        );
        let expiring = measure(
            account.id,
            "e",
            Weekly,
            pct(90),
            reset(h(1), true),
            Official,
        );
        let exhausted = measure(
            account.id,
            "x",
            Monthly,
            pct(0),
            reset(h(1), false),
            Official,
        );
        db.record_success(account.id, &[unknown, expiring, exhausted], NOW, None)
            .await
            .unwrap();
        let fields = |w: &Value| {
            (
                w["left"].clone(),
                w["resetAt"].clone(),
                w["approximate"].clone(),
            )
        };
        let t = h(1) - Duration::minutes(30);
        let before = parse(&snapshot(&db, false, t, false).await.unwrap());
        let windows = before["accounts"][0]["windows"].as_array().unwrap();
        assert_eq!(windows[0]["observedAt"], 0);
        assert_eq!(windows[0]["staleAfter"], milliseconds(h(12)));
        assert_eq!(windows[0]["partial"], false);
        assert_eq!(windows[0]["notStarted"], true);
        assert_eq!(windows[1]["notStarted"], false);
        assert_eq!(windows[2]["notStarted"], false);
        assert_eq!(
            windows.iter().map(fields).collect::<Vec<_>>(),
            [
                (json!(null), json!(null), json!(false)),
                (json!(90.0), json!(milliseconds(h(1))), json!(true)),
                (json!(0.0), json!(milliseconds(h(1))), json!(false)),
            ]
        );
        let after = parse(&snapshot(&db, false, h(1), false).await.unwrap());
        let windows = after["accounts"][0]["windows"].as_array().unwrap();
        assert_eq!(
            windows.iter().map(fields).collect::<Vec<_>>(),
            [
                (json!(null), json!(null), json!(false)),
                (json!(null), json!(milliseconds(h(1))), json!(true)),
                (json!(null), json!(milliseconds(h(1))), json!(false)),
            ]
        );
        db.close().await;
        drop(dir);
    }

    #[tokio::test]
    async fn shares_names_only_when_allowed_and_reads_the_current_alias() {
        let (dir, db) = open().await;
        let account = add(&db, "anthropic-claude", "Old Alias", false, 0).await;
        let changes = AccountChanges {
            alias: Alias::new("Current Alias").unwrap(),
            color: "none".into(),
            paused: false,
        };
        db.update_account(account.id, &changes).await.unwrap();
        let model = QuotaWindow {
            key: WindowKey::new("models").unwrap(),
            kind: Weekly,
            scope: Scope::ModelGroup("Current Model".into()),
            unit: Unit::Percent,
            pool: None,
        };
        let m = build(account.id, model, pct(50), reset(h(2), false), Official);
        let product = measure(
            account.id,
            "product",
            Monthly,
            pct(40),
            reset(h(3), false),
            Official,
        );
        db.record_success(account.id, &[m, product], NOW, None)
            .await
            .unwrap();

        let off = snapshot(&db, false, NOW, false).await.unwrap();
        let off_text = std::str::from_utf8(&off).unwrap();
        assert!(!off_text.contains("Current Alias"));
        assert!(!off_text.contains("Current Model"));
        let off_json = parse(&off);
        assert!(off_json["accounts"][0].get("alias").is_none());
        for w in off_json["accounts"][0]["windows"].as_array().unwrap() {
            assert!(w.get("modelGroup").is_none());
        }

        let on = snapshot(&db, false, NOW, true).await.unwrap();
        let stale = milliseconds(h(12));
        let windows = json!([
            {"kind": "weekly", "minutes": null, "modelGroup": "Current Model", "left": 50.0,
             "observedAt": 0, "staleAfter": stale, "resetAt": milliseconds(h(2)),
             "approximate": false, "partial": true, "notStarted": false, "source": "official"},
            {"kind": "monthly", "minutes": null, "left": 40.0, "observedAt": 0,
             "staleAfter": stale, "resetAt": milliseconds(h(3)), "approximate": false,
             "partial": false, "notStarted": false, "source": "official"}
        ]);
        assert_eq!(
            parse(&on),
            json!({
                "generatedAt": 0,
                "paused": false,
                "accounts": [{
                    "provider": "Claude", "number": 1, "alias": "Current Alias",
                    "paused": false, "failed": false, "windows": windows
                }]
            })
        );
        let on_text = std::str::from_utf8(&on).unwrap();
        let id = account.id.to_string();
        assert!(!on_text.contains("Old Alias"));
        assert!(!on_text.contains(&id));
        assert!(!on_text.contains("anthropic-claude"));
        db.close().await;
        drop(dir);
    }

    #[tokio::test]
    async fn storage_errors_are_returned_as_store_errors() {
        let (dir, db) = open().await;
        db.close().await;
        assert_eq!(
            snapshot(&db, false, NOW, false).await,
            Err(StoreError::Unavailable)
        );
        drop(dir);
    }
}
