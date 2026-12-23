//! IPC commands of the app itself. Secrets never appear here.

use std::path::{Path, PathBuf};

use serde::Serialize;
use storage::{OpenError, list_backups, restore_backup};
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;
use time::UtcDateTime;

use crate::{
    preferences::{self, Locale, Preferences},
    shell,
    state::Storage,
};

/// Whether the local data can be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum StorageState {
    Ready,
    /// The file is damaged and was not changed.
    Damaged,
    /// A newer version of the app wrote the file.
    Newer,
    /// The file cannot be opened.
    Unavailable,
}

/// Public information about the running app.
#[derive(Debug, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct AppInfo {
    version: &'static str,
    storage: StorageState,
    /// When the newest backup was made, in Unix milliseconds. Only for damaged data.
    #[cfg_attr(test, ts(type = "number | null"))]
    #[serde(rename = "backupAt")]
    backup_at: Option<i64>,
}

/// The preferences and the language that results from them.
#[derive(Debug, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct Appearance {
    preferences: Preferences,
    locale: Locale,
}

/// Why a command failed. The interface has a text for each cause.
#[derive(Debug, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum CommandError {
    Storage,
    Window,
    /// The account or the provider does not exist.
    NotFound,
    /// The provider already has an account with this name.
    Duplicate,
    InvalidName,
    /// The user closed the prompt.
    Cancelled,
    /// There is already a prompt open.
    Busy,
    /// The text cannot be a key.
    InvalidKey,
    KeyInUse,
    /// The provider refused the key.
    KeyRejected,
    NotEntitled,
    Offline,
    /// The provider failed or answered something else.
    Provider,
    /// Windows could not keep the key.
    Credentials,
    NoValues,
    InvalidPercent,
    InvalidReset,
    InvalidTime,
    /// The settings of Claude Code could not be read or changed.
    ClaudeSettings,
    /// The settings of Claude Code turn the status line off.
    StatusLineOff,
    /// The official CLI is not installed.
    CliMissing,
    CliOutdated,
    /// The sign-in in the browser was not completed.
    SignInFailed,
    /// The CLI did not protect the session, so it was closed.
    Unprotected,
    /// Another account already belongs to the person who signed in.
    AccountInUse,
    /// Someone else signed in to an existing account.
    OtherAccount,
    /// The provider session could not be closed, so nothing was deleted yet.
    SessionOpen,
    /// The account is still listed, so the user can try again.
    DeletionStopped,
    Autostart,
    /// The plan has a wrong text, price or date.
    InvalidPlan,
    /// The file could not be written.
    Export,
    /// The new version could not be found, downloaded or started.
    UpdateFailed,
    /// The new version is not signed by the owner, or comes from somewhere else.
    UpdateRefused,
}

fn storage_state(storage: &Storage) -> StorageState {
    match &storage.core {
        Ok(_) => StorageState::Ready,
        Err(OpenError::Damaged) => StorageState::Damaged,
        Err(OpenError::NewerVersion) => StorageState::Newer,
        Err(_) => StorageState::Unavailable,
    }
}

/// The stored preferences, or the default ones when they cannot be read.
pub(crate) async fn current_preferences(storage: &Storage) -> Preferences {
    match &storage.core {
        Ok(core) => preferences::load(&core.database).await.unwrap_or_default(),
        Err(_) => Preferences::default(),
    }
}

/// The language to show with these preferences.
pub(crate) fn locale(chosen: Preferences) -> Locale {
    chosen.language.resolve(sys_locale::get_locale().as_deref())
}

/// Returns the version of the running app and the state of its data.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn app_info(storage: State<'_, Storage>) -> AppInfo {
    let state = storage_state(&storage);
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        storage: state,
        backup_at: (state == StorageState::Damaged)
            .then(|| newest_backup(&storage))
            .flatten()
            .and_then(|path| made_at(&path)),
    }
}

fn newest_backup(storage: &Storage) -> Option<PathBuf> {
    list_backups(&storage.backups()).ok()?.into_iter().next()
}

/// The time in the name of a backup, in Unix milliseconds.
fn made_at(backup: &Path) -> Option<i64> {
    let seconds: i64 = backup
        .file_stem()?
        .to_str()?
        .strip_prefix("argos-")?
        .parse()
        .ok()?;
    seconds.checked_mul(1000)
}

/// Replaces damaged data with the newest backup, or with nothing if there is none, and starts again. The
/// damaged file is kept.
#[tauri::command]
pub(crate) async fn repair_storage(
    app: AppHandle,
    storage: State<'_, Storage>,
) -> Result<(), CommandError> {
    if storage_state(&storage) != StorageState::Damaged {
        return Err(CommandError::Storage);
    }
    let (file, backup) = (storage.file(), newest_backup(&storage));
    tauri::async_runtime::spawn_blocking(move || {
        restore_backup(&file, backup.as_deref(), UtcDateTime::now())
    })
    .await
    .map_err(|_| CommandError::Storage)?
    .map_err(|_| CommandError::Storage)?;
    app.request_restart();
    Ok(())
}

/// Whether Windows starts the app when the user signs in. Windows keeps the answer, because the user can
/// also change it there.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the handle by value.
pub(crate) fn get_autostart(app: AppHandle) -> Result<bool, CommandError> {
    app.autolaunch()
        .is_enabled()
        .map_err(|_| CommandError::Autostart)
}

/// Starts the tray icon with Windows, or stops doing it.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the handle by value.
pub(crate) fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), CommandError> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable()
    } else {
        manager.disable()
    }
    .map_err(|_| CommandError::Autostart)
}

/// Returns the theme and language.
#[tauri::command]
pub(crate) async fn get_preferences(
    storage: State<'_, Storage>,
) -> Result<Appearance, CommandError> {
    let preferences = current_preferences(&storage).await;
    Ok(Appearance {
        preferences,
        locale: locale(preferences),
    })
}

/// Stores the theme and language and applies them.
#[tauri::command]
pub(crate) async fn set_preferences(
    app: AppHandle,
    storage: State<'_, Storage>,
    preferences: Preferences,
) -> Result<Appearance, CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    preferences::save(&core.database, preferences)
        .await
        .map_err(|_| CommandError::Storage)?;
    let locale = locale(preferences);
    shell::apply(&app, preferences.theme, locale).map_err(|_| CommandError::Window)?;
    Ok(Appearance {
        preferences,
        locale,
    })
}

/// Opens the dashboard from the popover, on the page of `account` if there is one. It is async because Tauri
/// cannot create a window from a synchronous command on Windows.
#[tauri::command]
pub(crate) async fn open_dashboard(
    app: AppHandle,
    account: Option<String>,
) -> Result<(), CommandError> {
    shell::open_dashboard_on(&app, account).map_err(|_| CommandError::Window)
}

/// The account that the popover asked for, once. The page only looks for it in its own list.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn take_account(asked: State<'_, shell::Asked>) -> Option<String> {
    asked.take()
}

/// Hides the popover.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the handle by value.
pub(crate) fn hide_popover(app: AppHandle) -> Result<(), CommandError> {
    shell::hide_popover(&app).map_err(|_| CommandError::Window)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_storage_failure_has_a_state() {
        let state = |error| {
            storage_state(&Storage {
                data: PathBuf::new(),
                core: Err(error),
            })
        };
        assert_eq!(state(OpenError::Damaged), StorageState::Damaged);
        assert_eq!(state(OpenError::NewerVersion), StorageState::Newer);
        assert_eq!(
            state(std::io::Error::other("disk").into()),
            StorageState::Unavailable
        );
    }

    #[test]
    fn the_date_of_a_backup_is_in_its_name() {
        assert_eq!(
            made_at(Path::new("x/argos-000000000012.sqlite")),
            Some(12_000)
        );
        assert_eq!(made_at(Path::new("x/other.sqlite")), None);
    }
}
