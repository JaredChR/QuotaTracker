//! The `Claude` adapter against a stand-in for `claude`.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

mod common;

use std::{fs, sync::Arc};

use app_core::{ProviderAdapter, SyncErrorKind};
use cli_runner::UntrustedProgram;
use common::{FixedClock, account, program};
use providers::{CLAUDE, Claude};
use tempfile::TempDir;

/// The stand-in reads its behaviour from the name of its folder.
async fn fetch(scenario: &str) -> Result<usize, SyncErrorKind> {
    let dir = TempDir::new().unwrap();
    let exe = dir.path().join(scenario).join("claude.exe");
    fs::create_dir(exe.parent().unwrap()).unwrap();
    fs::copy(env!("CARGO_BIN_EXE_fake-claude"), &exe).unwrap();
    let find = move || program(exe.to_str().unwrap());
    let claude = Claude::with_program(dir.path().to_owned(), Arc::new(FixedClock), find).unwrap();
    let account = account(CLAUDE);
    claude.revoke(&account).await.unwrap();
    let result = claude.fetch(&account).await;
    result.map(|list| list.len()).map_err(|e| e.kind)
}

#[tokio::test]
async fn each_ending_has_its_own_result() {
    for (scenario, expected) in [
        ("works", Ok(2)),
        ("fails", Err(SyncErrorKind::Upstream)),
        ("broken", Err(SyncErrorKind::UnexpectedFormat)),
        ("old", Err(SyncErrorKind::CliOutdated)),
        ("signed-out", Err(SyncErrorKind::AuthExpired)),
        ("key", Err(SyncErrorKind::NotEntitled)),
    ] {
        assert_eq!(fetch(scenario).await, expected, "{scenario}");
    }
}

#[tokio::test]
async fn a_missing_cli_is_reported() {
    let dir = TempDir::new().unwrap();
    let claude = Claude::with_program(dir.path().to_owned(), Arc::new(FixedClock), || {
        Err(UntrustedProgram::Missing)
    })
    .unwrap();
    let error = claude.check_installed().await.unwrap_err();
    assert_eq!(error.kind, SyncErrorKind::CliMissing);
}
