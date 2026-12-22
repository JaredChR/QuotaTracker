//! The `Codex` adapter against a stand-in for the CLI, with real directories and processes.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};

use app_core::{Account, Clock, ProfileError, ProfileStore, ProviderAdapter, SyncErrorKind};
use cli_runner::{Program, UntrustedProgram};
use core_domain::{AccountId, Alias, ProviderId};
use providers::{CODEX, Codex, SignInError};
use tempfile::TempDir;
use time::{UtcDateTime, macros::utc_datetime};

const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> UtcDateTime {
        NOW
    }
}

struct Profiles(PathBuf);

impl ProfileStore for Profiles {
    fn create(&self, id: AccountId) -> Result<PathBuf, ProfileError> {
        let path = self.0.join(id.to_string());
        fs::create_dir_all(&path)?;
        Ok(path)
    }
    fn remove(&self, _: AccountId) -> Result<(), ProfileError> {
        Ok(())
    }
}

struct Fixture {
    dir: TempDir,
    codex: Codex<Profiles>,
}

fn fixture() -> Fixture {
    let dir = TempDir::new().unwrap();
    let codex = Codex::with_program(
        Profiles(dir.path().to_owned()),
        dir.path().to_owned(),
        Arc::new(FixedClock),
        || {
            let path = Path::new(env!("CARGO_BIN_EXE_fake-codex"));
            Program::verify(path, &[path.parent().unwrap().to_owned()])
        },
    )
    .unwrap();
    Fixture { dir, codex }
}

impl Fixture {
    fn account(&self, scenario: &str) -> Account {
        let account = Account {
            id: AccountId::new(uuid::Uuid::new_v4()),
            provider_id: ProviderId::new(CODEX).unwrap(),
            alias: Alias::new("Example").unwrap(),
            color: "none".into(),
            secret_ref: None,
            identity_hash: None,
            paused: false,
            created_at: NOW,
        };
        fs::create_dir_all(self.home(&account)).unwrap();
        fs::write(self.home(&account).join("scenario"), scenario).unwrap();
        account
    }

    fn home(&self, account: &Account) -> PathBuf {
        self.dir.path().join(account.id.to_string()).join("codex")
    }

    async fn fails_with(&self, account: &Account) -> SyncErrorKind {
        self.codex.fetch(account).await.unwrap_err().kind
    }
}

#[tokio::test]
async fn two_accounts_never_share_a_session() {
    let f = fixture();
    let (one, two) = (f.account(""), f.account(""));
    let mut opened = String::new();
    let identity = f
        .codex
        .sign_in(one.id, |address| {
            opened = address.to_owned();
            true
        })
        .await
        .unwrap();
    assert!(opened.starts_with("https://auth.openai.com/"));
    assert!(!format!("{identity:?}").contains("user-1"));

    let list = f.codex.fetch(&one).await.unwrap();
    assert_eq!(list.len(), 2);
    assert!(list.iter().all(|m| m.account_id() == one.id));
    assert_eq!(f.fails_with(&two).await, SyncErrorKind::AuthExpired);

    // Who has the session can be asked later, and only for the account that has one.
    let later = f.codex.identity(one.id).await.unwrap();
    assert_eq!(later.hash("salt", CODEX), identity.hash("salt", CODEX));
    assert!(f.codex.identity(two.id).await.is_none());

    f.codex.revoke(&one).await.unwrap();
    assert_eq!(f.fails_with(&one).await, SyncErrorKind::AuthExpired);
    // Also for an account that never signed in.
    f.codex.revoke(&two).await.unwrap();
}

#[tokio::test]
async fn the_account_is_recognised_by_its_user_and_then_by_its_address() {
    let f = fixture();
    let mut hashes = Vec::new();
    for scenario in ["", "", "no-user"] {
        let account = f.account(scenario);
        let identity = f.codex.sign_in(account.id, |_| true).await.unwrap();
        hashes.push(identity.hash("salt", CODEX));
    }
    assert_eq!(hashes[0], hashes[1]);
    assert_ne!(hashes[0], hashes[2]);
}

#[tokio::test]
async fn failures_have_their_own_cause() {
    use SyncErrorKind::{CliOutdated, Offline, UnexpectedFormat, Upstream};
    let f = fixture();
    for (scenario, kind) in [
        ("offline", Offline),
        ("unknown-method", CliOutdated),
        ("old", CliOutdated),
        ("broken", UnexpectedFormat),
        ("closes", Upstream),
    ] {
        assert_eq!(f.fails_with(&f.account(scenario)).await, kind, "{scenario}");
    }
}

#[tokio::test]
async fn a_missing_cli_is_reported() {
    let dir = TempDir::new().unwrap();
    let codex = Codex::with_program(
        Profiles(dir.path().to_owned()),
        dir.path().to_owned(),
        Arc::new(FixedClock),
        || Err(UntrustedProgram::Missing),
    )
    .unwrap();
    let f = Fixture { dir, codex };
    assert!(f.codex.check_installed().is_err());
    assert_eq!(
        f.fails_with(&f.account("")).await,
        SyncErrorKind::CliMissing
    );
}

#[tokio::test]
async fn credentials_in_plain_text_are_refused_and_removed() {
    let f = fixture();
    let account = f.account("plain-text");
    let result = f.codex.sign_in(account.id, |_| true).await;
    assert_eq!(result.unwrap_err(), SignInError::PlainText);
    let home = f.home(&account);
    assert!(!home.join("auth.json").exists() && !home.join("session").exists());

    // Also when they appear later.
    let later = f.account("");
    f.codex.sign_in(later.id, |_| true).await.unwrap();
    fs::write(f.home(&later).join("auth.json"), "{}").unwrap();
    assert_eq!(f.fails_with(&later).await, SyncErrorKind::AuthExpired);
}

#[tokio::test]
async fn a_sign_in_that_does_not_end_well_is_an_error() {
    let f = fixture();
    let refused = f.account("refused");
    let result = f.codex.sign_in(refused.id, |_| true).await;
    assert_eq!(result.unwrap_err(), SignInError::NotCompleted);

    let bad = f.account("bad-address");
    let result = f.codex.sign_in(bad.id, |_| unreachable!()).await;
    assert_eq!(result.unwrap_err(), SignInError::UnknownAddress);

    let no_browser = f.account("");
    let result = f.codex.sign_in(no_browser.id, |_| false).await;
    assert_eq!(result.unwrap_err(), SignInError::Browser);
}

#[tokio::test]
async fn someone_who_is_signing_in_does_not_stop_the_other_accounts() {
    let f = fixture();
    let (ready, waiting) = (f.account(""), f.account("waits"));
    f.codex.sign_in(ready.id, |_| true).await.unwrap();
    let (opened, is_open) = tokio::sync::oneshot::channel();
    let sign_in = f.codex.sign_in(waiting.id, |_| opened.send(()).is_ok());
    let sync = async {
        is_open.await.unwrap();
        f.codex.fetch(&ready).await
    };
    tokio::select! {
        _ = sign_in => panic!("nobody completed it"),
        result = sync => assert!(result.is_ok()),
    }
}

#[tokio::test]
async fn only_reading_methods_are_used() {
    let f = fixture();
    let account = f.account("");
    f.codex.sign_in(account.id, |_| true).await.unwrap();
    f.codex.fetch(&account).await.unwrap();
    f.codex.revoke(&account).await.unwrap();
    let log = fs::read_to_string(f.home(&account).join("requests")).unwrap();
    for line in log.lines() {
        let request: serde_json::Value = serde_json::from_str(line).unwrap();
        let method = request["method"].as_str().unwrap();
        // Nothing here starts a conversation or uses a reset credit.
        assert!(
            [
                "initialize",
                "initialized",
                "account/login/start",
                "account/read",
                "account/rateLimits/read",
                "account/logout"
            ]
            .contains(&method),
            "{method}"
        );
    }
}
