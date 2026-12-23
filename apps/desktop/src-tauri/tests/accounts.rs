//! Life of an account with the real database, credential store and directories (threat T01).
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use std::{fs, path::Path};

use app_core::{
    Account, AccountRepository, AccountService, NewAccount, ProfileStore, ProviderSessions,
    Revocation, RevokeError, Secret, SecretStore,
};
use core_domain::{Alias, ProviderId};
use secrets::CredentialManager;
use storage::{Database, ProfileDirectories};
use time::UtcDateTime;

struct NoSessions;

#[allow(clippy::unused_async_trait_impl)] // The fake answers at once.
impl ProviderSessions for NoSessions {
    async fn revoke(&self, _: &Account) -> Result<(), RevokeError> {
        Ok(())
    }
}

/// Searches every file for the text as UTF-8 and as UTF-16. Returns how many files were read.
fn assert_absent(dir: &Path, text: &str) -> usize {
    let utf16: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let mut files = 0;
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            files += assert_absent(&path, text);
            continue;
        }
        let bytes = fs::read(&path).unwrap();
        for needle in [text.as_bytes(), &utf16] {
            assert!(
                !bytes.windows(needle.len()).any(|w| w == needle),
                "found in {}",
                path.display()
            );
        }
        files += 1;
    }
    files
}

#[tokio::test]
async fn a_credential_lives_only_in_the_windows_store_and_leaves_with_its_account() {
    let canary = format!("canary-{}", app_core::SecretRef::random());
    let dir = tempfile::TempDir::new().unwrap();
    let now = UtcDateTime::from_unix_timestamp(1_800_000_000).unwrap();
    let records = Database::open(
        &dir.path().join("argos.sqlite"),
        &dir.path().join("backups"),
        now,
    )
    .await
    .unwrap();
    let service = AccountService {
        records: records.clone(),
        secrets: CredentialManager::TEST,
        profiles: ProfileDirectories::new(dir.path()),
        sessions: NoSessions,
    };
    let new = NewAccount {
        provider_id: ProviderId::new("opencode-go").unwrap(),
        alias: Alias::new("Test").unwrap(),
        color: "teal".into(),
    };
    let secret = Secret::new(&canary).unwrap_or_else(|_| unreachable!());

    let account = service
        .add_with_secret(new.clone(), &secret, now)
        .await
        .unwrap();
    let reference = account.secret_ref.unwrap();
    let stored = CredentialManager::TEST
        .read(reference)
        .unwrap()
        .map(|s| s.expose() == canary);
    let duplicate = service
        .add_with_secret(new, &secret, now)
        .await
        .unwrap_err();
    service.profiles.create(account.id).unwrap();
    let files_while_added = assert_absent(dir.path(), &canary);
    let report = service.delete(account.id, Revocation::Required).await;
    // Delete the test entry before any assertion can stop the test.
    CredentialManager::TEST.delete(reference).unwrap();

    assert_eq!(stored, Some(true));
    assert!(!format!("{account:?} {duplicate:?} {duplicate}").contains(&canary));
    assert!(files_while_added >= 1);
    assert!(report.unwrap().credential_deleted);
    assert_eq!(records.list_accounts().await.unwrap(), Vec::new());
    assert!(
        fs::read_dir(dir.path().join("profiles"))
            .unwrap()
            .next()
            .is_none()
    );
    records.close().await;
    assert_absent(dir.path(), &canary);
}
