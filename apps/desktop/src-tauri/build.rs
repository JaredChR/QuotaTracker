//! Declares the IPC commands, so that each one needs an explicit permission.

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "app_info",
        "get_preferences",
        "set_preferences",
        "list_overview",
        "sync_accounts",
        "set_monitoring_paused",
        "connect_with_key",
        "replace_key",
        "connect_with_browser",
        "connect_local",
        "status_line_change",
        "reconnect_status_line",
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
        "dismiss_alerts",
        "list_limits",
        "limit_history",
        "recommend",
        "get_advisor",
        "set_advisor",
        "list_plans",
        "set_subscription",
        "set_account_rule",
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
    ]);
    if let Err(error) =
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
    {
        println!("cargo::error={error:#}");
    }
}
