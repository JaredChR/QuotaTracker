# ADR-0016: Alerts and Windows notifications

Status: accepted, pending owner review · 2026-12-22

**Context.** The app must tell about thresholds, resets, ended sessions and persistent errors, once each, grouped, and
not at night. Tauri 2 has a notification plugin, but its desktop part cannot react to a click.

**Decision.**
- The rules are a pure function in `app-core` over stored facts. What was told is stored too, so a restart does not
  repeat it. A period is recognised by its reset with a tolerance of a quarter of its length, because providers move
  the reset of one period by seconds.
- Only the highest threshold that was passed is told. Old, expired, unknown and typed values never raise one.
- A reset is told only when the limit had reached 90% before. The mark for it is stored and never shown.
- News of 20 seconds go in one notification. During quiet hours they only appear in the overview.
- `tauri-winrt-notification` 0.8.1 (MIT or Apache-2.0, from the Tauri project) shows the notification with a safe API.
  It uses `windows`, which Tauri already brings.
- Migration 0002 adds `alert_event.cycle_ends_at`.

**Consequences.** Windows shows notifications only for programs that it knows, through the shortcut that the installer
creates. A copy that was not installed shows its alerts only in its own windows; it does not borrow the name of
another program. Clicks work while the app is running.
