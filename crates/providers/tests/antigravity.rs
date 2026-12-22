//! The `Antigravity` adapter against a stand-in for `agy`.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

mod common;

use std::{fs, sync::Arc};

use app_core::{ProviderAdapter, SyncErrorKind};
use cli_runner::UntrustedProgram;
use common::{FixedClock, account, program};
use providers::{ANTIGRAVITY, Antigravity};
use tempfile::TempDir;

/// The stand-in reads its behaviour from the name of its folder, because `agy` has no profile.
async fn fetch(scenario: &str) -> Result<usize, SyncErrorKind> {
    let dir = TempDir::new().unwrap();
    let exe = dir.path().join(scenario).join("agy.exe");
    fs::create_dir(exe.parent().unwrap()).unwrap();
    fs::copy(env!("CARGO_BIN_EXE_fake-agy"), &exe).unwrap();
    let find = move || program(exe.to_str().unwrap());
    let agy = Antigravity::with_program(dir.path().to_owned(), Arc::new(FixedClock), find).unwrap();
    let account = account(ANTIGRAVITY);
    agy.revoke(&account).await.unwrap();
    let result = agy.fetch(&account).await;
    result.map(|list| list.len()).map_err(|e| e.kind)
}

#[tokio::test]
async fn each_ending_has_its_own_result() {
    for (scenario, expected) in [
        ("works", Ok(1)),
        ("offline", Err(SyncErrorKind::Offline)),
        ("fails", Err(SyncErrorKind::Upstream)),
        ("broken", Err(SyncErrorKind::UnexpectedFormat)),
        ("old", Err(SyncErrorKind::CliOutdated)),
    ] {
        assert_eq!(fetch(scenario).await, expected, "{scenario}");
    }
}

/// Version 1.5.7 does this without a console. It takes the whole deadline of 15 seconds.
#[tokio::test]
async fn a_version_that_hangs_is_too_old() {
    assert_eq!(fetch("hangs").await, Err(SyncErrorKind::CliOutdated));
}

#[tokio::test]
async fn a_missing_cli_is_reported() {
    let dir = TempDir::new().unwrap();
    let agy = Antigravity::with_program(dir.path().to_owned(), Arc::new(FixedClock), || {
        Err(UntrustedProgram::Missing)
    })
    .unwrap();
    let error = agy.check_installed().await.unwrap_err();
    assert_eq!(error.kind, SyncErrorKind::CliMissing);
}
