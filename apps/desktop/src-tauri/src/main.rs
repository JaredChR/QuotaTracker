//! Composition root of the desktop app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ipc;
mod preferences;
mod shell;
mod texts;

use std::path::PathBuf;

use storage::{Database, OpenError};
use tauri::{App, AppHandle, Manager, RunEvent};
use time::UtcDateTime;

/// Starts only the tray icon. Used when Windows starts the app.
const TRAY_ONLY: &str = "--tray";
/// Keeps the data somewhere else, so that automatic checks never touch the data of the user.
const DATA_DIR: &str = "CUPO_DATA_DIR";

/// The database, or why it could not be opened. The app still runs, to explain the problem.
pub(crate) struct Storage(pub(crate) Result<Database, OpenError>);

fn main() -> tauri::Result<()> {
    let app = tauri::Builder::default()
        // Must be the first plugin, so that a second start does nothing else.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .manage(shell::PopoverState::default())
        .invoke_handler(tauri::generate_handler![
            ipc::app_info,
            ipc::get_preferences,
            ipc::set_preferences,
            ipc::open_dashboard,
            ipc::hide_popover
        ])
        .setup(|app| Ok(start(app)?))
        .build(tauri::generate_context!())?;
    app.run(|app, event| match event {
        // Closing the last window leaves the tray icon. "Quit" sends a code.
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Exit => {
            if let Ok(database) = &app.state::<Storage>().0 {
                tauri::async_runtime::block_on(database.close());
            }
        }
        _ => {}
    });
    Ok(())
}

fn start(app: &App) -> tauri::Result<()> {
    let data = match std::env::var_os(DATA_DIR) {
        Some(dir) => PathBuf::from(dir),
        None => app.path().app_local_data_dir()?,
    };
    let (file, backups) = (data.join("cupo.sqlite"), data.join("backups"));
    let open = Database::open(&file, &backups, UtcDateTime::now());
    app.manage(Storage(tauri::async_runtime::block_on(open)));
    let handle = app.handle();
    let chosen = tauri::async_runtime::block_on(ipc::current_preferences(&app.state::<Storage>()));
    handle.set_theme(chosen.theme.native());
    shell::create_tray(handle, ipc::locale(chosen))?;
    if !std::env::args().any(|arg| arg == TRAY_ONLY) {
        shell::open_dashboard(handle)?;
    }
    Ok(())
}

fn show(app: &AppHandle) {
    // Nobody is there to receive the error; the first instance keeps running.
    let _ = shell::open_dashboard(app);
}
