# ADR-0013: Tray, windows and preferences

Status: accepted with Phase 6 · 2026-12-21

**Decision.**
- `tauri-plugin-single-instance` keeps one process. A second start opens the main window of the first one.
- Tauri creates no window at start-up. Rust creates the main window and the popover when they are needed and destroys
  them afterwards, so the tray alone has no webview process.
- Each window has its own capability with only the commands that it uses.
- `sys-locale` reads the Windows language, because the tray menu needs it before any webview exists. Rust decides the
  language and the theme, and the page asks for them.
- Tray texts come from the same locale files as the page.
- `lucide-react` provides the icons; only the ones used are in the build.

**Alternatives.** Hiding windows instead of destroying them opens faster, but keeps the webview memory all the time.
Reading the language in the page would give the tray a second source of truth.

**Consequences.** Opening the main window takes the start time of a webview. `ARGOS_DATA_DIR` lets automatic checks use
a temporary data folder; it holds no secret and gives no access that the user does not already have.
