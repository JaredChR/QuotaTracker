//! Composition root of the desktop app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod accounts;
mod alerts;
mod insights;
mod ipc;
mod overview;
mod phone;
mod phone_snapshot;
mod preferences;
mod shell;
mod state;
mod texts;
mod tools;
mod uninstall;
mod updates;

use std::path::PathBuf;

use secrets::CredentialManager;
use tauri::{App, AppHandle, Manager, RunEvent, async_runtime::JoinHandle};
use tauri_plugin_autostart::MacosLauncher;

use crate::{preferences::Preferences, state::Storage};

/// Starts only the tray icon. Used when Windows starts the app.
const TRAY_ONLY: &str = "--tray";
/// Keeps the data somewhere else, so that automatic checks never touch the data or the keys of the user.
const DATA_DIR: &str = "ARGOS_DATA_DIR";

/// Work that ends with the app.
struct Background(Vec<JoinHandle<()>>);

fn main() -> tauri::Result<()> {
    let context = tauri::generate_context!();
    let has = |wanted: &str| std::env::args().any(|arg| arg == wanted);
    if has(uninstall::UNINSTALL) {
        // There is no window and no other instance: the uninstaller closed it.
        if let Some((data, credentials)) = place(&context.config().identifier) {
            let work = uninstall::run(&data, credentials, has(uninstall::DELETE_DATA));
            tauri::async_runtime::block_on(work);
        }
        return Ok(());
    }
    let app = tauri::Builder::default()
        // Must be the first plugin, so that a second start does nothing else.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![TRAY_ONLY]),
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(shell::PopoverState::default())
        .manage(shell::Asked::default())
        .manage(updates::Updates::default())
        .manage(phone::Phone::default())
        .invoke_handler(tauri::generate_handler![
            ipc::app_info,
            ipc::get_preferences,
            ipc::set_preferences,
            ipc::open_dashboard,
            ipc::take_account,
            ipc::hide_popover,
            ipc::get_autostart,
            ipc::set_autostart,
            ipc::repair_storage,
            accounts::list_overview,
            accounts::sync_account,
            accounts::set_monitoring_paused,
            accounts::connect_with_key,
            accounts::replace_key,
            accounts::connect_with_browser,
            accounts::connect_local,
            tools::get_tool,
            tools::accept_tool,
            accounts::sign_in_again,
            accounts::cancel_sign_in,
            accounts::add_manual_account,
            accounts::record_manual,
            accounts::update_account,
            accounts::delete_account,
            alerts::get_alert_settings,
            alerts::set_alert_settings,
            alerts::read_alerts,
            alerts::dismiss_alerts,
            insights::list_limits,
            insights::limit_history,
            insights::list_plans,
            insights::set_subscription,
            insights::export_history,
            updates::get_updates,
            updates::set_automatic_updates,
            updates::check_updates,
            updates::install_update,
            phone::phone_status,
            phone::start_phone,
            phone::stop_phone,
            phone::decide_phone,
            phone::unlink_phone
        ])
        .setup(|app| Ok(start(app)?))
        .build(context)?;
    app.run(|app, event| match event {
        // Closing the last window leaves the tray icon. "Quit" sends a code.
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Exit => {
            app.state::<phone::Phone>().stop();
            for task in &app.state::<Background>().0 {
                task.abort();
            }
            if let Ok(core) = &app.state::<Storage>().core {
                tauri::async_runtime::block_on(core.database.close());
            }
        }
        _ => {}
    });
    Ok(())
}

/// The folder of the data and the credentials that belong to it. Otherwise a check, which starts without
/// accounts, would take the keys of the user for orphans.
fn place(identifier: &str) -> Option<(PathBuf, CredentialManager)> {
    if let Some(dir) = std::env::var_os(DATA_DIR) {
        return Some((dir.into(), CredentialManager::TEST));
    }
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    Some((local.join(identifier), CredentialManager::APP))
}

fn start(app: &App) -> tauri::Result<()> {
    let (data, credentials) = place(&app.config().identifier).ok_or(tauri::Error::UnknownPath)?;
    let handle = app.handle();
    // Checking a large database takes a while, and the icon does not need it.
    shell::create_tray(handle, ipc::locale(Preferences::default()))?;
    let storage = tauri::async_runtime::block_on(Storage::open(data, credentials));
    let mut tasks = Vec::new();
    if let Ok(core) = &storage.core {
        tasks.extend(core.run(handle));
    }
    app.manage(storage);
    tasks.push(tauri::async_runtime::spawn(updates::watch(handle.clone())));
    app.manage(Background(tasks));
    let cleaner = handle.clone();
    tauri::async_runtime::spawn(async move {
        if let Ok(core) = &cleaner.state::<Storage>().core {
            // Not urgent: after a failure it is tried again the next time.
            let _ = core.accounts.remove_orphan_secrets().await;
        }
    });
    let chosen = tauri::async_runtime::block_on(ipc::current_preferences(&app.state::<Storage>()));
    shell::apply(handle, chosen.theme, ipc::locale(chosen))?;
    if !std::env::args().any(|arg| arg == TRAY_ONLY) {
        shell::open_dashboard(handle)?;
    }
    Ok(())
}

fn show(app: &AppHandle) {
    // Nobody is there to receive the error; the first instance keeps running.
    let _ = shell::open_dashboard(app);
}
