//! The `Copilot` adapter against a stand-in for the CLI, with real directories and processes.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

mod common;

use std::{fs, path::PathBuf, sync::Arc};

use app_core::{Account, ProviderAdapter, SyncErrorKind};
use common::{FixedClock, Profiles, account, program};
use providers::{COPILOT, Copilot, SignInError};
use tempfile::TempDir;

struct Fixture {
    dir: TempDir,
    copilot: Copilot<Profiles>,
}

fn fixture() -> Fixture {
    let dir = TempDir::new().unwrap();
    let copilot = Copilot::with_program(
        Profiles(dir.path().to_owned()),
        dir.path().to_owned(),
        Arc::new(FixedClock),
        || program(env!("CARGO_BIN_EXE_fake-copilot")),
    )
    .unwrap();
    Fixture { dir, copilot }
}

impl Fixture {
    fn profile(&self, account: &Account) -> PathBuf {
        self.dir.path().join(account.id.to_string())
    }

    fn account(&self, scenario: &str) -> Account {
        let account = account(COPILOT);
        fs::create_dir_all(self.profile(&account)).unwrap();
        self.become_(&account, scenario);
        account
    }

    fn become_(&self, account: &Account, scenario: &str) {
        fs::write(self.profile(account).join("scenario"), scenario).unwrap();
    }

    async fn sign_in(&self, account: &Account) -> Result<(String, String), SignInError> {
        let mut shown = (String::new(), String::new());
        let show = |page: &str, code: &str| {
            shown = (page.to_owned(), code.to_owned());
            true
        };
        self.copilot.sign_in(account.id, show).await.map(|_| shown)
    }

    async fn fails_with(&self, account: &Account) -> SyncErrorKind {
        self.copilot.fetch(account).await.unwrap_err().kind
    }
}

#[tokio::test]
async fn signing_in_belongs_to_one_profile_and_can_be_forgotten() {
    let f = fixture();
    let (one, two) = (f.account(""), f.account(""));
    let (page, code) = f.sign_in(&one).await.unwrap();
    assert_eq!(
        (page.as_str(), code.as_str()),
        ("https://github.com/login/device", "AB12-CD34")
    );
    assert_eq!(f.copilot.fetch(&one).await.unwrap().len(), 1);
    assert_eq!(f.fails_with(&two).await, SyncErrorKind::AuthExpired);
    assert!(f.copilot.identity(one.id).await.is_some());
    assert!(f.copilot.identity(two.id).await.is_none());

    f.copilot.revoke(&one).await.unwrap();
    assert_eq!(f.fails_with(&one).await, SyncErrorKind::AuthExpired);
    f.copilot.revoke(&two).await.unwrap();
}

#[tokio::test]
async fn failures_have_their_own_cause() {
    use SyncErrorKind::{CliOutdated, Internal, Upstream};
    let f = fixture();
    for (scenario, kind) in [
        ("fails", Upstream),
        ("closes", Upstream),
        ("old", CliOutdated),
        // The account of `gh` was not chosen here.
        ("gh", Internal),
    ] {
        let account = f.account("");
        f.sign_in(&account).await.unwrap();
        f.become_(&account, scenario);
        assert_eq!(f.fails_with(&account).await, kind, "{scenario}");
    }
}

#[tokio::test]
async fn a_sign_in_that_does_not_end_well_is_an_error() {
    let f = fixture();
    for (scenario, error) in [
        ("refused", SignInError::NotCompleted),
        ("bad-address", SignInError::UnknownAddress),
        ("plain-text", SignInError::PlainText),
    ] {
        let account = f.account(scenario);
        assert_eq!(f.sign_in(&account).await.unwrap_err(), error, "{scenario}");
        // The token is gone.
        let config = f.profile(&account).join("copilot/config.json");
        assert!(scenario != "plain-text" || !config.exists());
    }
    let account = f.account("");
    let result = f.copilot.sign_in(account.id, |_, _| false).await;
    assert_eq!(result.unwrap_err(), SignInError::Browser);
}

#[tokio::test]
async fn a_token_in_a_file_is_never_used() {
    let f = fixture();
    let account = f.account("");
    f.sign_in(&account).await.unwrap();
    let config = f.profile(&account).join("copilot/config.json");
    fs::write(config, r#"{"token":"github_pat_made_up"}"#).unwrap();
    assert_eq!(f.fails_with(&account).await, SyncErrorKind::AuthExpired);
}

#[tokio::test]
async fn a_cancelled_sign_in_does_not_block_the_next_one() {
    let f = fixture();
    let (waiting, ready) = (f.account("waits"), f.account(""));
    let (shown, is_shown) = tokio::sync::oneshot::channel();
    tokio::select! {
        _ = f.copilot.sign_in(waiting.id, |_, _| shown.send(()).is_ok()) => panic!("nobody completed it"),
        result = is_shown => result.unwrap(),
    }
    f.sign_in(&ready).await.unwrap();
}

#[tokio::test]
async fn only_reading_methods_are_used() {
    let f = fixture();
    let account = f.account("");
    f.sign_in(&account).await.unwrap();
    f.copilot.fetch(&account).await.unwrap();
    f.copilot.revoke(&account).await.unwrap();
    let log = fs::read_to_string(f.profile(&account).join("requests")).unwrap();
    assert!(
        log.lines()
            .all(|m| ["auth.getStatus", "account.getQuota"].contains(&m)),
        "{log}"
    );
}
