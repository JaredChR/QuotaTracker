//! Declares the IPC commands, so that each one needs an explicit permission.

fn main() {
    // Tauri does not look at them, and a build would keep the icon of the one before.
    println!("cargo::rerun-if-changed=icons");
    let manifest = tauri_build::AppManifest::new().commands(&[
        "app_info",
        "get_preferences",
        "set_preferences",
        "list_overview",
        "sync_account",
        "set_monitoring_paused",
        "connect_with_key",
        "replace_key",
        "connect_with_browser",
        "connect_local",
        "get_tool",
        "accept_tool",
        "sign_in_again",
        "cancel_sign_in",
        "add_manual_account",
        "record_manual",
        "update_account",
        "delete_account",
        "get_alert_settings",
        "set_alert_settings",
        "read_alerts",
        "dismiss_alerts",
        "list_limits",
        "limit_history",
        "list_plans",
        "set_subscription",
        "export_history",
        "get_autostart",
        "set_autostart",
        "repair_storage",
        "get_updates",
        "set_automatic_updates",
        "check_updates",
        "install_update",
        "open_dashboard",
        "take_account",
        "hide_popover",
        "phone_status",
        "start_phone",
        "stop_phone",
        "decide_phone",
        "unlink_phone",
    ]);
    if let Err(error) =
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
    {
        println!("cargo::error={error:#}");
    }
}
