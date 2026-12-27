//! Repository behaviour on real temporary database files.

#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use std::path::PathBuf;

use app_core::{
    Account, AccountChanges, AccountRepository, Billing, HistoryRepository, PlanKind,
    PlanRepository, Price, QuotaRepository, SecretRef, SettingsRepository, StoreError,
    Subscription, SyncErrorKind, parse_day,
};
use core_domain::{
    AccountId, Alias, Amount, Amounts, Known, PoolId, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind,
};
use sqlx::{Connection, SqliteConnection, sqlite::SqliteConnectOptions};
use storage::{Database, OpenError, list_backups, restore_backup};
use tempfile::TempDir;
use time::UtcDateTime;

const DAY: i64 = 86_400;
const T0: i64 = 1_800_000_000 - 1_800_000_000 % DAY;

struct Fixture {
    dir: TempDir,
    db: Database,
}

impl Fixture {
    async fn new() -> Self {
        let dir = TempDir::new().unwrap();
        let db = open(&dir).await.unwrap();
        Self { dir, db }
    }

    fn file(&self) -> PathBuf {
        file(&self.dir)
    }

    /// Independent connection, to inspect what is really stored.
    async fn raw(&self) -> SqliteConnection {
        SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(self.file()))
            .await
            .unwrap()
    }

    async fn count(&self, table: &'static str) -> i64 {
        let sql = sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {table}"));
        let mut raw = self.raw().await;
        let count = sqlx::query_scalar(sql).fetch_one(&mut raw).await.unwrap();
        raw.close().await.unwrap();
        count
    }

    /// Changes the file as another version of the app would. Closing the connection explicitly matters: a
    /// dropped one is closed later, in the background, and still changes the files.
    async fn change(&self, sql: &'static str) {
        let mut raw = self.raw().await;
        sqlx::raw_sql(sql).execute(&mut raw).await.unwrap();
        raw.close().await.unwrap();
    }

    async fn account(&self, alias: &str) -> AccountId {
        let account = account(alias);
        self.db.add_account(&account).await.unwrap();
        account.id
    }

    async fn record(&self, id: AccountId, measurements: &[QuotaMeasurement], seconds: i64) {
        self.db
            .record_success(id, measurements, at(seconds), None)
            .await
            .unwrap();
    }
}

fn file(dir: &TempDir) -> PathBuf {
    dir.path().join("data").join("argos.sqlite")
}

async fn open(dir: &TempDir) -> Result<Database, OpenError> {
    Database::open(&file(dir), &dir.path().join("backups"), at(T0)).await
}

fn at(seconds: i64) -> UtcDateTime {
    UtcDateTime::from_unix_timestamp(seconds).unwrap()
}

fn account(alias: &str) -> Account {
    Account {
        id: AccountId::new(uuid::Uuid::new_v4()),
        provider_id: ProviderId::new("codex").unwrap(),
        alias: Alias::new(alias).unwrap(),
        color: "teal".into(),
        secret_ref: None,
        identity_hash: Some(format!("hash of {alias}")),
        paused: false,
        created_at: at(T0),
    }
}

fn window(key: &str, unit: Unit) -> QuotaWindow {
    QuotaWindow {
        key: WindowKey::new(key).unwrap(),
        kind: WindowKind::Rolling { minutes: 300 },
        scope: Scope::Product,
        unit,
        pool: None,
    }
}

fn measure(
    id: AccountId,
    window: QuotaWindow,
    reading: Known<Reading>,
    observed: i64,
) -> QuotaMeasurement {
    let reset = Known::Known(Reset {
        at: at(T0 + 400 * DAY),
        precision: ResetPrecision::Exact,
    });
    let validity = Validity::new(at(observed), at(observed + 600)).unwrap();
    QuotaMeasurement::new(id, window, reading, reset, SourceClass::Official, validity).unwrap()
}

fn used(id: AccountId, percent: u32, observed: i64) -> QuotaMeasurement {
    let used = Some(Amount::from_f64(percent.into()).unwrap());
    let reading = Reading::new(
        Unit::Percent,
        Amounts {
            used,
            ..Amounts::default()
        },
    )
    .unwrap();
    measure(
        id,
        window("codex/300", Unit::Percent),
        Known::Known(reading),
        observed,
    )
}

fn unknown(id: AccountId, observed: i64) -> QuotaMeasurement {
    measure(
        id,
        window("codex/300", Unit::Percent),
        Known::Unknown(UnknownReason::ParseFailed),
        observed,
    )
}

#[tokio::test]
async fn accounts_round_trip_and_reject_duplicates() {
    let f = Fixture::new().await;
    let mut first = account("Personal");
    first.secret_ref = Some(SecretRef::random());
    f.db.add_account(&first).await.unwrap();
    assert_eq!(f.db.list_accounts().await.unwrap(), [first.clone()]);
    assert_eq!(
        f.db.get_account(first.id).await.unwrap(),
        Some(first.clone())
    );
    assert_eq!(f.db.get_account(account("Absent").id).await.unwrap(), None);

    let same_alias = Account {
        identity_hash: None,
        ..account("Personal")
    };
    assert_eq!(
        f.db.add_account(&same_alias).await,
        Err(StoreError::Duplicate)
    );
    let same_identity = Account {
        identity_hash: first.identity_hash.clone(),
        ..account("Other")
    };
    assert_eq!(
        f.db.add_account(&same_identity).await,
        Err(StoreError::Duplicate)
    );

    let changes = AccountChanges {
        alias: Alias::new("Trabajo ñ").unwrap(),
        color: "plum".into(),
        paused: true,
    };
    f.db.update_account(first.id, &changes).await.unwrap();
    let stored = f.db.list_accounts().await.unwrap().remove(0);
    assert_eq!(
        (stored.alias, stored.color, stored.paused),
        (changes.alias.clone(), changes.color.clone(), true)
    );

    let missing = AccountId::new(uuid::Uuid::new_v4());
    assert_eq!(
        f.db.update_account(missing, &changes).await,
        Err(StoreError::NotFound)
    );
    assert_eq!(
        f.db.delete_account(missing).await,
        Err(StoreError::NotFound)
    );
}

#[tokio::test]
async fn deleting_an_account_leaves_no_rows_and_no_text_in_the_files() {
    const CANARY: &str = "canary-alias-7f3a";
    let f = Fixture::new().await;
    let id = f.account(CANARY).await;
    let kept = f.account("Other").await;
    f.record(id, &[used(id, 100, T0)], T0).await;
    f.record(kept, &[used(kept, 5, T0)], T0).await;
    f.db.record_failure(id, SyncErrorKind::Timeout, at(T0), None)
        .await
        .unwrap();
    let mut raw = f.raw().await;
    let text = id.to_string();
    sqlx::query("INSERT INTO subscription (account_id, plan) VALUES (?, 'plus')")
        .bind(&text)
        .execute(&mut raw)
        .await
        .unwrap();
    // Older versions stored rules, which stay in the file until their account is deleted.
    sqlx::query("INSERT INTO account_rule (account_id, reserve, priority) VALUES (?, 20, 1)")
        .bind(&text)
        .execute(&mut raw)
        .await
        .unwrap();
    sqlx::query("INSERT INTO alert_event (account_id, window_id, kind, dedup_key, raised_at) VALUES (?, 1, 'x', 'x', 1)")
        .bind(&text)
        .execute(&mut raw)
        .await
        .unwrap();
    raw.close().await.unwrap();

    f.db.delete_account(id).await.unwrap();

    for (table, rows) in [
        ("account", 1),
        ("quota_window", 1),
        ("quota_snapshot", 1),
        ("quota_daily", 1),
        ("sync_status", 1),
        ("subscription", 0),
        ("account_rule", 0),
        ("alert_event", 0),
    ] {
        assert_eq!(f.count(table).await, rows, "{table}");
    }
    f.db.close().await;
    for entry in std::fs::read_dir(f.file().parent().unwrap()).unwrap() {
        let bytes = std::fs::read(entry.unwrap().path()).unwrap();
        assert!(!bytes.windows(CANARY.len()).any(|w| w == CANARY.as_bytes()));
    }
}

#[tokio::test]
async fn every_kind_of_measurement_survives_storage() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let credits = |used, limit| Amounts {
        used,
        limit,
        remaining: None,
    };
    let some = |micros| Some(Amount::from_micros(micros).unwrap());
    let validity = Validity::new(at(T0), at(T0)).unwrap();
    let build = |window, reading, reset, source| {
        QuotaMeasurement::new(id, window, reading, reset, source, validity).unwrap()
    };
    let approximate = Known::Known(Reset {
        at: at(T0 + 5),
        precision: ResetPrecision::Approximate,
    });
    let all = vec![
        used(id, 0, T0),
        build(
            QuotaWindow {
                kind: WindowKind::Monthly,
                scope: Scope::ModelGroup("Claude: GPT".into()),
                pool: Some(PoolId::new("shared").unwrap()),
                ..window("limit-unknown", Unit::Credits)
            },
            Known::Known(Reading::new(Unit::Credits, credits(some(1), None)).unwrap()),
            Known::Unknown(UnknownReason::WindowNotStarted),
            SourceClass::Local,
        ),
        build(
            QuotaWindow {
                kind: WindowKind::Weekly,
                ..window("overspent", Unit::Custom("x".into()))
            },
            Known::Known(
                Reading::new(Unit::Custom("x".into()), credits(some(i64::MAX), some(3))).unwrap(),
            ),
            approximate,
            SourceClass::Manual,
        ),
        build(
            QuotaWindow {
                kind: WindowKind::Other,
                ..window("nothing", Unit::Tokens)
            },
            Known::Unknown(UnknownReason::NotReported),
            Known::Unknown(UnknownReason::NotReported),
            SourceClass::Estimated,
        ),
    ];
    f.record(id, &all, T0).await;
    assert_eq!(f.db.latest_measurements().await.unwrap(), all);
}

#[tokio::test]
async fn equal_values_extend_one_row_and_gaps_start_another() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    for minute in 0..5 {
        f.record(id, &[used(id, 10, T0 + minute * 300)], T0).await;
    }
    assert_eq!(f.count("quota_snapshot").await, 1);
    let span: (i64, i64) =
        sqlx::query_as("SELECT first_observed_at, observed_at FROM quota_snapshot")
            .fetch_one(&mut f.raw().await)
            .await
            .unwrap();
    assert_eq!(span, (T0, T0 + 1200));

    // The same observation read again adds nothing, however late.
    f.record(id, &[used(id, 10, T0 + 1200)], T0 + 9000).await;
    f.record(id, &[used(id, 11, T0 + 1500)], T0).await;
    assert_eq!(f.count("quota_snapshot").await, 2);
    f.record(id, &[used(id, 11, T0 + 1500 + 3601)], T0).await;
    assert_eq!(f.count("quota_snapshot").await, 3);
}

#[tokio::test]
async fn after_the_clock_moves_back_the_newest_reading_still_wins() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    f.record(id, &[used(id, 10, T0 + 5000)], T0).await;
    let corrected = used(id, 20, T0);
    f.record(id, std::slice::from_ref(&corrected), T0).await;
    assert_eq!(f.db.latest_measurements().await.unwrap(), [corrected]);
}

#[tokio::test]
async fn windows_that_are_no_longer_reported_are_hidden_but_kept() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let old = measure(
        id,
        window("old", Unit::Percent),
        Known::Unknown(UnknownReason::NotReported),
        T0,
    );
    f.record(id, &[used(id, 1, T0), old.clone()], T0).await;
    f.record(id, &[used(id, 1, T0 + 60)], T0).await;
    assert_eq!(
        f.db.latest_measurements().await.unwrap(),
        [used(id, 1, T0 + 60)]
    );
    f.record(id, &[used(id, 1, T0 + 60), old], T0).await;
    assert_eq!(f.db.latest_measurements().await.unwrap().len(), 2);
    assert_eq!(f.count("quota_window").await, 2);
}

#[tokio::test]
async fn a_failure_keeps_the_last_value_and_a_success_clears_it() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    assert_eq!(
        f.db.sync_status(id).await.unwrap(),
        app_core::SyncStatus::default()
    );
    f.record(id, &[used(id, 40, T0)], T0).await;
    for i in 1..=2 {
        let next = Some(at(T0 + 100));
        f.db.record_failure(id, SyncErrorKind::AuthExpired, at(T0 + i), next)
            .await
            .unwrap();
    }
    let status = f.db.sync_status(id).await.unwrap();
    assert_eq!(
        (status.failure_count, status.error),
        (2, Some(SyncErrorKind::AuthExpired))
    );
    assert_eq!(
        (status.last_attempt_at, status.last_success_at),
        (Some(at(T0 + 2)), Some(at(T0)))
    );
    assert_eq!(status.next_attempt_at, Some(at(T0 + 100)));
    assert_eq!(
        f.db.latest_measurements().await.unwrap(),
        [used(id, 40, T0)]
    );

    f.record(id, &[used(id, 41, T0 + 9)], T0 + 9).await;
    let status = f.db.sync_status(id).await.unwrap();
    assert_eq!(
        (status.failure_count, status.error, status.next_attempt_at),
        (0, None, None)
    );

    let missing = AccountId::new(uuid::Uuid::new_v4());
    let result =
        f.db.record_failure(missing, SyncErrorKind::Offline, at(T0), None)
            .await;
    assert_eq!(result, Err(StoreError::NotFound));
}

#[tokio::test]
async fn a_measurement_of_another_account_is_refused() {
    let f = Fixture::new().await;
    let (a, b) = (f.account("a").await, f.account("b").await);
    let result =
        f.db.record_success(a, &[used(a, 1, T0), used(b, 2, T0)], at(T0), None)
            .await;
    assert_eq!(result, Err(StoreError::InvalidData));
    assert_eq!(f.count("quota_window").await, 0);
    assert_eq!(f.count("sync_status").await, 0);
}

#[tokio::test]
async fn daily_rows_never_count_unknown_as_a_value() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    f.record(id, &[unknown(id, T0)], T0).await;
    assert_eq!(f.count("quota_daily").await, 0);
    let day = [(100, 1), (100, 2), (30, 3), (100, 4), (60, 5)];
    for (percent, second) in day {
        f.record(id, &[used(id, percent, T0 + second)], T0).await;
    }
    f.record(id, &[unknown(id, T0 + 6)], T0).await;
    f.record(id, &[used(id, 2, T0 + DAY)], T0).await;
    let rows: Vec<(i64, i64, i64, i64)> = sqlx::query_as(
        "SELECT max_used_micros, last_used_micros, exhausted_count, samples FROM quota_daily ORDER BY day_utc",
    )
    .fetch_all(&mut f.raw().await)
    .await
    .unwrap();
    assert_eq!(
        rows,
        [
            (100_000_000, 60_000_000, 2, 5),
            (2_000_000, 2_000_000, 0, 1)
        ]
    );
}

#[tokio::test]
async fn pruning_keeps_the_latest_value_and_the_daily_rows() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    for day in 0..3 {
        f.record(
            id,
            &[used(id, 10 + u32::try_from(day).unwrap(), T0 + day * DAY)],
            T0,
        )
        .await;
    }
    assert_eq!(f.db.prune_history(at(T0 + DAY)).await.unwrap(), 1);
    assert_eq!(f.db.prune_history(at(T0 + 300 * DAY)).await.unwrap(), 1);
    assert_eq!(
        f.db.latest_measurements().await.unwrap(),
        [used(id, 12, T0 + 2 * DAY)]
    );
    assert_eq!(f.count("quota_daily").await, 3);
}

#[tokio::test]
async fn settings_are_replaced() {
    let f = Fixture::new().await;
    assert_eq!(f.db.setting("theme").await.unwrap(), None);
    f.db.set_setting("theme", "dark").await.unwrap();
    f.db.set_setting("theme", "'; DROP TABLE setting; --")
        .await
        .unwrap();
    assert_eq!(
        f.db.setting("theme").await.unwrap().as_deref(),
        Some("'; DROP TABLE setting; --")
    );
}

#[tokio::test]
async fn data_survives_reopening_without_needless_backups() {
    let f = Fixture::new().await;
    f.account("a").await;
    f.db.close().await;
    let db = open(&f.dir).await.unwrap();
    assert_eq!(db.list_accounts().await.unwrap().len(), 1);
    assert_eq!(
        list_backups(&f.dir.path().join("backups")).unwrap(),
        Vec::<PathBuf>::new()
    );
}

#[tokio::test]
async fn a_newer_database_is_not_touched() {
    let f = Fixture::new().await;
    f.account("a").await;
    f.change("UPDATE _sqlx_migrations SET version = 9999 WHERE version = 2")
        .await;
    f.db.close().await;
    let before = std::fs::read(f.file()).unwrap();
    assert!(matches!(open(&f.dir).await, Err(OpenError::NewerVersion)));
    assert_eq!(std::fs::read(f.file()).unwrap(), before);
}

#[tokio::test]
async fn a_pending_migration_makes_a_backup_and_three_are_kept() {
    let f = Fixture::new().await;
    f.account("a").await;
    // The file seems to come from before the last migration. Applying it again fails, which also shows
    // that a failed migration leaves the data and the backup in place.
    f.change("DELETE FROM _sqlx_migrations WHERE version > 1")
        .await;
    f.db.close().await;
    let backups = f.dir.path().join("backups");
    std::fs::create_dir(&backups).unwrap();
    std::fs::write(backups.join("mine.sqlite"), "user file").unwrap();
    // What a power cut left.
    std::fs::write(backups.join("argos.partial"), "half a copy").unwrap();
    for _ in 0..5 {
        assert!(open(&f.dir).await.is_err());
    }
    let found = list_backups(&backups).unwrap();
    assert_eq!(found.len(), 3);
    assert!(found[0] > found[1]);
    assert!(backups.join("mine.sqlite").exists());
    assert!(!backups.join("argos.partial").exists());
    let mut copy = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&found[0]))
        .await
        .unwrap();
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM account")
        .fetch_one(&mut copy)
        .await
        .unwrap();
    assert_eq!((rows, f.count("account").await), (1, 1));
}

#[tokio::test]
async fn a_damaged_file_is_kept_and_a_backup_can_replace_it() {
    let f = Fixture::new().await;
    f.account("a").await;
    f.db.close().await;
    let backup = f.dir.path().join("argos-000000000001.sqlite");
    std::fs::copy(f.file(), &backup).unwrap();

    // A broken header and a page overwritten in the middle are different failures.
    let healthy = std::fs::read(f.file()).unwrap();
    let mut torn = healthy.clone();
    torn[4096..].fill(0xAB);
    for damaged in [vec![0xAB; 8192], torn] {
        std::fs::write(f.file(), &damaged).unwrap();
        assert!(matches!(open(&f.dir).await, Err(OpenError::Damaged)));
        assert_eq!(std::fs::read(f.file()).unwrap(), damaged);

        let kept = restore_backup(&f.file(), Some(&backup), at(T0)).unwrap();
        assert_eq!(std::fs::read(kept).unwrap(), damaged);
        let db = open(&f.dir).await.unwrap();
        assert_eq!(db.list_accounts().await.unwrap().len(), 1);
        db.close().await;
    }

    let kept = restore_backup(&f.file(), None, at(T0)).unwrap();
    assert!(kept.exists());
    let db = open(&f.dir).await.unwrap();
    assert_eq!(db.list_accounts().await.unwrap().len(), 0);
    db.close().await;
}

/// An antivirus or a backup program can have the file open for a moment.
#[cfg(windows)]
#[tokio::test]
async fn a_backup_waits_until_the_file_is_free() {
    use std::os::windows::fs::OpenOptionsExt;

    let f = Fixture::new().await;
    f.db.close().await;
    let backup = f.dir.path().join("argos-000000000001.sqlite");
    std::fs::copy(f.file(), &backup).unwrap();
    let busy = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(f.file())
        .unwrap();
    let release = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        drop(busy);
    });
    restore_backup(&f.file(), Some(&backup), at(T0)).unwrap();
    release.join().unwrap();
    assert!(open(&f.dir).await.is_ok());
}

#[tokio::test]
async fn an_identity_belongs_to_one_account_of_a_provider() {
    let dir = TempDir::new().unwrap();
    let db = open(&dir).await.unwrap();
    let (a, b) = (account("a"), account("b"));
    for new in [&a, &b] {
        db.add_account(new).await.unwrap();
    }
    db.set_identity(a.id, "someone").await.unwrap();
    // Signing in again records the same value.
    db.set_identity(a.id, "someone").await.unwrap();
    assert_eq!(
        db.set_identity(b.id, "someone").await,
        Err(StoreError::Duplicate)
    );
    let missing = AccountId::new(uuid::Uuid::new_v4());
    assert_eq!(
        db.set_identity(missing, "other").await,
        Err(StoreError::NotFound)
    );
    let all = db.list_accounts().await.unwrap();
    let found = all.iter().find(|x| x.id == a.id).unwrap();
    assert_eq!(found.identity_hash.as_deref(), Some("someone"));
}

#[tokio::test]
async fn an_alert_is_recorded_once_for_each_period() {
    use app_core::{Alert, AlertKind, AlertRepository};
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let m = used(id, 95, T0);
    f.record(id, std::slice::from_ref(&m), T0).await;
    let alert = |cycle: i64, raised: i64| Alert {
        account_id: id,
        window: Some(m.window().key.clone()),
        kind: AlertKind::Used(90),
        cycle_ends_at: Some(at(cycle)),
        raised_at: at(raised),
        seen: false,
        read: false,
    };
    let (first, next) = (alert(T0 + 10, T0), alert(T0 + DAY, T0 + 20));
    f.db.record_alerts(&[first.clone(), alert(T0 + 10, T0 + 5)])
        .await
        .unwrap();
    f.db.record_alerts(std::slice::from_ref(&next))
        .await
        .unwrap();
    let all = f.db.alerts_since(at(T0)).await.unwrap();
    assert_eq!(all, [next.clone(), first.clone()]);

    // Reading does not hide.
    let read = async || {
        let all = f.db.alerts_since(at(T0)).await.unwrap();
        [(all[0].read, all[0].seen), (all[1].read, all[1].seen)]
    };
    f.db.read_alerts(Some("other"), at(T0 + DAY)).await.unwrap();
    assert_eq!(read().await, [(false, false); 2]);
    f.db.read_alerts(Some(&first.key()), at(T0 + DAY))
        .await
        .unwrap();
    assert_eq!(read().await, [(false, false), (true, false)]);
    f.db.read_alerts(None, at(T0 + DAY)).await.unwrap();
    assert_eq!(read().await, [(true, false); 2]);

    f.db.dismiss_alerts(at(T0 + 10)).await.unwrap();
    let seen = f.db.alerts_since(at(T0)).await.unwrap();
    assert_eq!([seen[0].seen, seen[1].seen], [false, true]);
    f.db.prune_alerts(at(T0 + 1)).await.unwrap();
    let next = Alert { read: true, ..next };
    assert_eq!(f.db.alerts_since(at(0)).await.unwrap(), [next]);
}

#[tokio::test]
async fn the_first_version_of_the_file_is_updated() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    f.change(
        "ALTER TABLE alert_event DROP COLUMN cycle_ends_at;
         ALTER TABLE alert_event DROP COLUMN read_at;
         ALTER TABLE quota_daily DROP COLUMN limit_micros;
         ALTER TABLE subscription DROP COLUMN kind;
         ALTER TABLE subscription DROP COLUMN billing;
         DROP TABLE account_rule;
         DELETE FROM _sqlx_migrations WHERE version > 1",
    )
    .await;
    f.db.close().await;
    let db = open(&f.dir).await.unwrap();
    assert_eq!(db.list_accounts().await.unwrap()[0].id, id);
    assert_eq!(f.count("alert_event").await, 0);
    let backups = list_backups(&f.dir.path().join("backups")).unwrap();
    assert_eq!(backups.len(), 1);
    db.close().await;
}

fn counted(id: AccountId, used: u32, limit: Option<u32>, observed: i64) -> QuotaMeasurement {
    let amount = |value: u32| Amount::from_f64(value.into()).unwrap();
    let amounts = Amounts {
        used: Some(amount(used)),
        limit: limit.map(amount),
        remaining: None,
    };
    let unit = Unit::parse("requests").unwrap();
    let reading = Reading::new(unit.clone(), amounts).unwrap();
    let reading = Known::Known(reading);
    measure(id, window("counted", unit), reading, observed)
}

#[tokio::test]
async fn chart_reads_only_one_limits_older_days_and_export_keeps_everything() {
    let f = Fixture::new().await;
    let a = f.account("A").await;
    let b = f.account("B").await;
    for time in [T0, T0 + DAY, T0 + DAY * 2] {
        f.record(a, &[used(a, 15, time), counted(a, 4, Some(10), time)], time)
            .await;
        f.record(b, &[used(b, 55, time)], time).await;
    }
    let key = WindowKey::new("codex/300").unwrap();
    let days =
        f.db.daily_range(a, &key, at(T0 + DAY).date(), at(T0 + DAY * 2).date())
            .await
            .unwrap();
    assert_eq!(days.len(), 1);
    assert_eq!(days[0].day, at(T0 + DAY).date());
    assert_eq!(days[0].used, Some(Amount::from_f64(15.0).unwrap()));
    assert_eq!(f.db.daily_use(at(T0).date()).await.unwrap().len(), 9);
}

#[tokio::test]
async fn one_status_read_preserves_errors_and_successes_by_account() {
    let f = Fixture::new().await;
    let a = f.account("A").await;
    let b = f.account("B").await;
    let c = f.account("C").await;
    f.record(a, &[used(a, 75, T0)], T0).await;
    f.db.record_failure(b, SyncErrorKind::RateLimited, at(T0), Some(at(T0 + DAY)))
        .await
        .unwrap();
    let statuses = f.db.sync_statuses().await.unwrap();
    assert_eq!(statuses.len(), 2);
    for id in [a, b, c] {
        assert_eq!(
            statuses.get(&id).copied().unwrap_or_default(),
            f.db.sync_status(id).await.unwrap()
        );
    }
}

#[tokio::test]
async fn a_daily_peak_keeps_both_halves_of_the_highest_fraction() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    for (second, used, limit) in [
        (0, 80, Some(100)),
        (1, 100, Some(200)),
        (2, 900, None),
        (DAY, 100, Some(200)),
        (DAY + 1, 80, Some(100)),
        (2 * DAY, 900, None),
        (2 * DAY + 1, 80, Some(100)),
    ] {
        let at = T0 + second;
        f.record(id, &[counted(id, used, limit, at)], at).await;
    }
    let days = f.db.daily_use(at(T0).date()).await.unwrap();
    assert_eq!(
        days.iter().map(|d| d.used).collect::<Vec<_>>(),
        [Some(Amount::from_f64(80.0).unwrap()); 3]
    );
}

#[tokio::test]
async fn a_remaining_amount_alone_can_establish_a_daily_percentage() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let reading = Reading::new(
        Unit::Requests,
        Amounts {
            used: None,
            remaining: Some(Amount::from_f64(25.0).unwrap()),
            limit: Some(Amount::HUNDRED),
        },
    )
    .unwrap();
    let m = measure(
        id,
        window("counted", Unit::Requests),
        Known::Known(reading),
        T0,
    );
    f.record(id, &[m], T0).await;
    let days = f.db.daily_use(at(T0).date()).await.unwrap();
    assert_eq!(days[0].used, Some(Amount::from_f64(75.0).unwrap()));
}

#[tokio::test]
async fn changed_capacity_does_not_create_hourly_use_or_a_rate() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    f.record(id, &[counted(id, 80, Some(200), T0)], T0).await;
    f.record(id, &[counted(id, 80, Some(100), T0 + 1800)], T0 + 1800)
        .await;
    let history =
        f.db.samples(id, &WindowKey::new("counted").unwrap(), at(T0))
            .await
            .unwrap();
    assert_eq!(app_core::use_by_hour(&history, UtcDateTime::hour), [0; 24]);
    assert_eq!(
        app_core::project(&history, WindowKind::Other, at(T0 + 1800)),
        app_core::Projection::Unknown
    );
}

#[tokio::test]
async fn an_unknown_is_not_a_reset_but_a_passed_reset_is() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    for second in [0, 10, 20, 30] {
        let at_time = T0 + second;
        let m = used(id, 100, at_time);
        let reset = if second < 20 { T0 + 20 } else { T0 + 40 };
        let m = QuotaMeasurement::new(
            id,
            m.window().clone(),
            m.last_reading().clone(),
            Known::Known(Reset {
                at: at(reset),
                precision: ResetPrecision::Exact,
            }),
            m.source(),
            m.validity(),
        )
        .unwrap();
        f.record(id, &[m], at_time).await;
        if second == 0 {
            f.record(id, &[unknown(id, T0 + 5)], T0 + 5).await;
        }
        let days = f.db.daily_use(at(T0).date()).await.unwrap();
        assert_eq!(days[0].exhausted, if second < 20 { 1 } else { 2 });
    }
}

#[tokio::test]
async fn an_existing_key_cannot_silently_change_units() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let old = counted(id, 10, Some(100), T0);
    f.record(id, std::slice::from_ref(&old), T0).await;
    let new = measure(
        id,
        window("counted", Unit::Percent),
        used(id, 30, T0 + 10).last_reading().clone(),
        T0 + 10,
    );
    assert!(
        f.db.record_success(id, &[new], at(T0 + 10), None)
            .await
            .is_err()
    );
    assert_eq!(f.db.latest_measurements().await.unwrap(), [old]);
}

#[tokio::test]
async fn upgrading_recounts_exhaustion_from_retained_observations() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    for second in [0, 20, 40] {
        let m = used(id, 100, T0 + second);
        let m = QuotaMeasurement::new(
            id,
            m.window().clone(),
            m.last_reading().clone(),
            Known::Known(Reset {
                at: at(T0 + second + 20),
                precision: ResetPrecision::Exact,
            }),
            m.source(),
            m.validity(),
        )
        .unwrap();
        f.record(id, &[m], T0 + second).await;
    }
    f.change(
        "UPDATE quota_daily SET exhausted_count=1;
              DELETE FROM _sqlx_migrations WHERE version > 4",
    )
    .await;
    f.db.close().await;
    let db = open(&f.dir).await.unwrap();
    assert_eq!(db.daily_use(at(T0).date()).await.unwrap()[0].exhausted, 3);
    db.close().await;
}

#[tokio::test]
async fn upgrading_a_released_history_repairs_known_peaks_and_keeps_older_days() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    for (when, used, size) in [
        (T0, 10, 100),
        (T0 + DAY, 80, 100),
        (T0 + DAY + 60, 100, 200),
    ] {
        f.record(id, &[counted(id, used, Some(size), when)], when)
            .await;
    }
    f.db.prune_history(at(T0 + DAY)).await.unwrap();
    f.change("UPDATE quota_window SET window_key = 'copilot/monthly';
              INSERT INTO alert_event(account_id,window_id,kind,dedup_key,raised_at)
                SELECT account_id,id,'used:75',account_id || '/copilot/monthly/used:75/42',42 FROM quota_window;
              UPDATE quota_daily SET max_used_micros=100000000, limit_micros=200000000 WHERE samples=2;
              DELETE FROM _sqlx_migrations WHERE version > 4").await;
    f.db.close().await;
    let db = open(&f.dir).await.unwrap();
    let days = db.daily_use(at(T0).date()).await.unwrap();
    assert_eq!(days[1].used, Some(Amount::from_f64(80.0).unwrap()));
    assert_eq!(days[0].used, Some(Amount::from_f64(10.0).unwrap()));
    assert_eq!(days[0].window.as_str(), "copilot/monthly/requests");
    let key: String = sqlx::query_scalar("SELECT dedup_key FROM alert_event")
        .fetch_one(&mut f.raw().await)
        .await
        .unwrap();
    assert_eq!(key, format!("{id}/copilot/monthly/requests/used:75/42"));
    assert_eq!(
        list_backups(&f.dir.path().join("backups")).unwrap().len(),
        1
    );
    db.close().await;
}

#[tokio::test]
async fn daily_use_is_a_percentage_of_the_limit_of_that_moment() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let both = |percent, used_up, limit, seconds| {
        [
            used(id, percent, seconds),
            counted(id, used_up, limit, seconds),
        ]
    };
    f.record(id, &both(40, 50, Some(200), T0), T0).await;
    // The plan grows, but the day still had its highest use before.
    f.record(id, &both(10, 5, Some(1000), T0 + 1), T0).await;
    f.record(id, &both(100, 7, None, T0 + DAY), T0).await;
    let days = |since: i64| {
        let since = at(since).date();
        let db = &f.db;
        async move {
            let days = db.daily_use(since).await.unwrap();
            days.into_iter()
                .map(|d| {
                    let used = d.used.map(|used| used.micros() / 1_000_000);
                    (d.window.as_str().to_owned(), used, d.exhausted)
                })
                .collect::<Vec<_>>()
        }
    };
    let row = |key: &str, used, exhausted| (key.to_owned(), used, exhausted);
    assert_eq!(
        days(T0).await,
        [
            row("codex/300", Some(40), 0),
            row("codex/300", Some(100), 1),
            row("counted", Some(25), 0),
            row("counted", None, 0),
        ]
    );
    assert_eq!(days(T0 + DAY).await.len(), 2);
}

#[tokio::test]
async fn samples_have_only_known_values_of_one_limit() {
    let f = Fixture::new().await;
    let (id, other) = (f.account("a").await, f.account("b").await);
    f.record(other, &[used(other, 77, T0)], T0).await;
    for m in [
        used(id, 10, T0),
        used(id, 10, T0 + 60),
        unknown(id, T0 + 120),
        used(id, 30, T0 + 180),
    ] {
        f.record(id, &[m], T0).await;
    }
    f.record(id, &[counted(id, 3, None, T0 + 200)], T0).await;
    let samples = async |key: &str, since| {
        let key = WindowKey::new(key).unwrap();
        let samples = f.db.samples(id, &key, at(since)).await.unwrap();
        let used = |s: &app_core::Sample| s.used.micros() / 1_000_000;
        samples
            .iter()
            .map(|s| {
                (
                    s.from.unix_timestamp() - T0,
                    s.to.unix_timestamp() - T0,
                    used(s),
                )
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(
        samples("codex/300", T0).await,
        [(0, 60, 10), (180, 180, 30)]
    );
    assert_eq!(samples("codex/300", T0 + 61).await, [(180, 180, 30)]);
    // Without its size, a count is not a percentage.
    assert_eq!(samples("counted", T0).await, []);
}

#[tokio::test]
async fn plans_are_replaced_and_checked() {
    let f = Fixture::new().await;
    let id = f.account("a").await;
    let mut plan = Subscription {
        plan: Some("Plus".into()),
        kind: PlanKind::Student,
        price: Some(Price {
            minor: 2000,
            currency: "USD".into(),
        }),
        billing: Billing::Yearly,
        renews_on: parse_day("2027-01-31"),
    };
    f.db.set_subscription(id, Some(&plan)).await.unwrap();
    assert_eq!(f.db.subscriptions().await.unwrap(), [(id, plan.clone())]);
    plan = Subscription {
        plan: None,
        kind: PlanKind::Free,
        price: None,
        billing: Billing::Monthly,
        renews_on: None,
    };
    f.db.set_subscription(id, Some(&plan)).await.unwrap();
    assert_eq!(f.db.subscriptions().await.unwrap(), [(id, plan.clone())]);
    plan.plan = Some(String::new());
    let refused = f.db.set_subscription(id, Some(&plan)).await;
    assert_eq!(refused, Err(StoreError::InvalidData));
    f.db.set_subscription(id, None).await.unwrap();
    assert_eq!(f.db.subscriptions().await.unwrap(), []);

    let nobody = AccountId::new(uuid::Uuid::nil());
    plan.plan = None;
    let refused = f.db.set_subscription(nobody, Some(&plan)).await;
    assert_eq!(refused, Err(StoreError::NotFound));
}
