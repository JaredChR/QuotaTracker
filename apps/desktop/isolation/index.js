// Runs in a sandboxed frame. Only known commands with plain-object payloads reach the core.
const ALLOWED = new Set(["app_info"]);

window.__TAURI_ISOLATION_HOOK__ = (message) => {
  if (!ALLOWED.has(message.cmd)) throw new Error("Blocked IPC command");
  return message;
};
