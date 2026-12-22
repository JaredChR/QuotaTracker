//! IPC commands and their data transfer objects. Secrets never appear here.

use serde::Serialize;
use storage::OpenError;
use tauri::{AppHandle, State};

use crate::{
    Storage,
    preferences::{self, Locale, Preferences},
    shell,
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
#[serde(rename_all = "lowercase")]
pub(crate) enum CommandError {
    Storage,
    Window,
}

fn storage_state(storage: &Storage) -> StorageState {
    match &storage.0 {
        Ok(_) => StorageState::Ready,
        Err(OpenError::Damaged) => StorageState::Damaged,
        Err(OpenError::NewerVersion) => StorageState::Newer,
        Err(_) => StorageState::Unavailable,
    }
}

/// The stored preferences, or the default ones when they cannot be read.
pub(crate) async fn current_preferences(storage: &Storage) -> Preferences {
    match &storage.0 {
        Ok(database) => preferences::load(database).await.unwrap_or_default(),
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
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        storage: storage_state(&storage),
    }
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
    let database = storage.0.as_ref().map_err(|_| CommandError::Storage)?;
    preferences::save(database, preferences)
        .await
        .map_err(|_| CommandError::Storage)?;
    let locale = locale(preferences);
    shell::apply(&app, preferences.theme, locale).map_err(|_| CommandError::Window)?;
    Ok(Appearance {
        preferences,
        locale,
    })
}

/// Opens the dashboard from the popover. It is async because Tauri cannot create a window from a
/// synchronous command on Windows.
#[tauri::command]
pub(crate) async fn open_dashboard(app: AppHandle) -> Result<(), CommandError> {
    shell::open_dashboard(&app).map_err(|_| CommandError::Window)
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
        let state = |error| storage_state(&Storage(Err(error)));
        assert_eq!(state(OpenError::Damaged), StorageState::Damaged);
        assert_eq!(state(OpenError::NewerVersion), StorageState::Newer);
        assert_eq!(
            state(std::io::Error::other("disk").into()),
            StorageState::Unavailable
        );
    }
}
