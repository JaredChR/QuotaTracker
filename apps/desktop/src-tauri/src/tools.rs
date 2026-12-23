//! Shows which official program the app runs for each provider, and says when it is not the same one.

use std::path::PathBuf;

use app_core::SettingsRepository;
use providers::{ANTIGRAVITY, CLAUDE, CODEX, COPILOT};
use serde::Serialize;
use tauri::State;

use crate::{
    ipc::CommandError,
    state::{Core, Storage},
};

/// The program of a provider.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct ToolView {
    path: String,
    /// The program that the user knows, when it is another one.
    before: Option<String>,
}

fn find(core: &Core, provider: &str) -> Result<String, CommandError> {
    let path: Option<PathBuf> = match provider {
        CODEX => core.codex.as_ref().and_then(|cli| cli.tool()),
        COPILOT => core.copilot.as_ref().and_then(|cli| cli.tool()),
        CLAUDE => core.claude.as_ref().and_then(|cli| cli.tool()),
        ANTIGRAVITY => core.antigravity.as_ref().and_then(|cli| cli.tool()),
        _ => return Err(CommandError::NotFound),
    };
    let path = path.ok_or(CommandError::CliMissing)?;
    let path = path.to_string_lossy();
    // Windows writes long paths with a prefix that nobody types.
    Ok(path.strip_prefix(r"\\?\").unwrap_or(&path).to_owned())
}

/// Compares the program with the one that the user knows. The first one is taken as known.
async fn compare(
    settings: &impl SettingsRepository,
    provider: &str,
    path: String,
) -> Result<ToolView, CommandError> {
    let key = key(provider);
    let known = settings.setting(&key).await?;
    if known.is_none() {
        settings.set_setting(&key, &path).await?;
    }
    Ok(ToolView {
        before: known.filter(|known| *known != path),
        path,
    })
}

fn key(provider: &str) -> String {
    format!("tool:{provider}")
}

/// Returns the program that the app runs for a provider.
#[tauri::command]
pub(crate) async fn get_tool(
    storage: State<'_, Storage>,
    provider: String,
) -> Result<ToolView, CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    compare(&core.database, &provider, find(core, &provider)?).await
}

/// The user knows the current program.
#[tauri::command]
pub(crate) async fn accept_tool(
    storage: State<'_, Storage>,
    provider: String,
) -> Result<(), CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    let path = find(core, &provider)?;
    Ok(core.database.set_setting(&key(&provider), &path).await?)
}

#[cfg(test)]
mod tests {
    use storage::Database;
    use time::UtcDateTime;

    use super::*;

    #[tokio::test]
    async fn another_program_is_noticed_until_it_is_accepted() {
        let dir = tempfile::tempdir().unwrap();
        let now = UtcDateTime::UNIX_EPOCH;
        let db = Database::open(&dir.path().join("a.sqlite"), dir.path(), now)
            .await
            .unwrap();
        let before = async |path: &str| {
            let view = compare(&db, CODEX, path.to_owned()).await.unwrap();
            view.before
        };
        assert_eq!(before("a.exe").await, None);
        assert_eq!(before("a.exe").await, None);
        assert_eq!(before("b.exe").await.as_deref(), Some("a.exe"));
        db.set_setting(&key(CODEX), "b.exe").await.unwrap();
        assert_eq!(before("b.exe").await, None);
        db.close().await;
    }
}
