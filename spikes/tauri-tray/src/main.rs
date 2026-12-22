// DISPOSABLE SPIKE - not production code. Measures tray-only cost; `--window` also opens a webview.
#![windows_subsystem = "windows"]
use tauri::{RunEvent, WebviewUrl, WebviewWindowBuilder, image::Image, tray::TrayIconBuilder};
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let icon = Image::new_owned([40u8, 120, 90, 255].repeat(32 * 32), 32, 32);
            TrayIconBuilder::new().icon(icon).tooltip("spike").build(app)?;
            if std::env::args().any(|a| a == "--window") {
                WebviewWindowBuilder::new(app, "main", WebviewUrl::default()).build()?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("spike failed")
        .run(|_, e| if let RunEvent::ExitRequested { api, .. } = e { api.prevent_exit() });
}
