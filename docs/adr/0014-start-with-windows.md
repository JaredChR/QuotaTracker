# ADR-0014: Start with Windows

Status: accepted with Phase 7 · 2026-12-22

**Decision.** `tauri-plugin-autostart` adds the app to the `Run` key of the current user, with `--tray`. It is off until
the user turns it on in Settings. The page calls two commands of the app, not the plugin, so it cannot choose the
program or its arguments.

**Alternatives.** Writing the registry key directly needs another dependency or more `unsafe`. A scheduled task or a
service can need administrator rights.

**Consequences.** Windows can turn the entry off in Task Manager. The app asks Windows each time and stores no copy of
the value.
