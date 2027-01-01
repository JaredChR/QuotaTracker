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

#[tokio::test]
async fn the_usage_command_is_guarded() {
    assert_eq!(fetch("env").await, Ok(2));
}

#[tokio::test]
async fn a_success_result_does_not_hide_a_nonzero_exit() {
    assert_eq!(fetch("success-nonzero").await, Err(SyncErrorKind::Upstream));
}

#[tokio::test]
async fn a_report_without_result_is_incomplete() {
    assert_eq!(
        fetch("no-result").await,
        Err(SyncErrorKind::UnexpectedFormat)
    );
}

#[tokio::test]
async fn an_error_result_is_rejected() {
    assert_eq!(fetch("is-error").await, Err(SyncErrorKind::Upstream));
}

#[tokio::test]
async fn an_error_subtype_is_rejected() {
    assert_eq!(fetch("error-subtype").await, Err(SyncErrorKind::Upstream));
}

#[tokio::test]
async fn truncated_output_is_rejected() {
    assert_eq!(
        fetch("truncated").await,
        Err(SyncErrorKind::UnexpectedFormat)
    );
}
