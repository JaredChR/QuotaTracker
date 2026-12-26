//! What the uninstaller cannot do by itself, because it is outside the folders of the app.

use std::path::Path;

use app_core::{AccountRepository, Revocation, SecretStore};
use providers::restore_status_line;
use secrets::CredentialManager;

use crate::state::Core;

/// Argument of the uninstaller.
pub(crate) const UNINSTALL: &str = "--uninstall";
/// The user also wants to delete the accounts.
pub(crate) const DELETE_DATA: &str = "--delete-data";

/// Takes an old version of the app out of Claude Code and, if asked, closes every session and deletes every credential. The
/// uninstaller deletes the files.
pub(crate) async fn run(data: &Path, credentials: CredentialManager, delete_data: bool) {
    // Nobody can read an error here. Each step is independent, so that one failure does not stop the rest.
    let _ = restore_status_line(data);
    // Opening it would create an empty database.
    if !delete_data || !data.is_dir() {
        return;
    }
    let Ok(core) = Core::open(data, credentials).await else {
        // Without the list of accounts, every credential of the app goes. Its names say which ones they are.
        for reference in credentials.list().unwrap_or_default() {
            let _ = credentials.delete(reference);
        }
        return;
    };
    for account in core.database.list_accounts().await.unwrap_or_default() {
        if core
            .accounts
            .delete(account.id, Revocation::Required)
            .await
            .is_err()
        {
            let _ = core.accounts.delete(account.id, Revocation::Skip).await;
        }
    }
    let _ = core.accounts.remove_orphan_secrets().await;
    core.database.close().await;
}

#[cfg(test)]
mod tests {
    use app_core::{Secret, SecretRef};

    use super::*;

    #[tokio::test]
    async fn without_data_nothing_is_created() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        run(&data, CredentialManager::TEST, true).await;
        assert!(!data.exists());
    }

    #[tokio::test]
    async fn damaged_data_leaves_no_credential_behind() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("argos.sqlite"), "not a database").unwrap();
        let store = CredentialManager::TEST;
        let reference = SecretRef::random();
        let secret = Secret::new("made-up-key").ok().unwrap();
        store.write(reference, &secret).unwrap();
        run(dir.path(), store, false).await;
        assert!(store.read(reference).unwrap().is_some());
        run(dir.path(), store, true).await;
        assert!(store.read(reference).unwrap().is_none());
    }
}
