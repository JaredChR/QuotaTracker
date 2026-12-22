// Runs in a sandboxed frame. Only known commands with plain-object payloads reach the core.
const ALLOWED = new Set([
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
  "get_autostart",
  "set_autostart",
  "repair_storage",
  "open_dashboard",
  "hide_popover",
  "plugin:event|listen",
  "plugin:event|unlisten",
]);

window.__TAURI_ISOLATION_HOOK__ = (message) => {
  if (!ALLOWED.has(message.cmd)) throw new Error("Blocked IPC command");
  return message;
};
