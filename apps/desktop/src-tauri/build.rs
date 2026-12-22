//! Declares the IPC commands, so that each one needs an explicit permission.

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "app_info",
        "get_preferences",
        "set_preferences",
        "open_dashboard",
        "hide_popover",
    ]);
    if let Err(error) =
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
    {
        println!("cargo::error={error:#}");
    }
}
