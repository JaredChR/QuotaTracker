//! What the uninstaller cannot do by itself, because it is outside the folders of the app.

use std::{path::Path, sync::Arc};

use app_core::{AccountRepository, Revocation, SystemClock};
use providers::Claude;
use secrets::CredentialManager;

use crate::state::Core;

/// Argument of the uninstaller.
pub(crate) const UNINSTALL: &str = "--uninstall";
/// The user also wants to delete the accounts.
pub(crate) const DELETE_DATA: &str = "--delete-data";

/// Takes the app out of Claude Code and, if asked, closes every session and deletes every credential. The
/// uninstaller deletes the files.
pub(crate) async fn run(data: &Path, credentials: CredentialManager, delete_data: bool) {
    // Nobody can read an error here. Each step is independent, so that one failure does not stop the rest.
    if let Ok(claude) = Claude::new(data, Path::new("").into(), Arc::new(SystemClock)) {
        let _ = claude.disconnect();
    }
    // Opening it would create an empty database.
    if !delete_data || !data.is_dir() {
        return;
    }
    let Ok(core) = Core::open(data, credentials).await else {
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
    use super::*;

    #[tokio::test]
    async fn without_data_nothing_is_created() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        run(&data, CredentialManager::TEST, true).await;
        assert!(!data.exists());
    }
}
