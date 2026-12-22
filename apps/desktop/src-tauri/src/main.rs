//! Composition root of the desktop app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ipc;

fn main() -> tauri::Result<()> {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![ipc::app_info])
        .run(tauri::generate_context!())
}
