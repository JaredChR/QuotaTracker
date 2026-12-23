# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow SemVer.

## [Unreleased]

### Added
- Provider feasibility study, design documents and decision records.
- Project skeleton: Rust workspace, Tauri shell with isolation and strict CSP, React frontend in English and
  Spanish, and quality checks in CI.
- Quota model with explicit unknown values, freshness and availability rules, and a local SQLite database with
  backups before each migration.
- Accounts can be added and deleted safely in the core: credentials live only in Windows Credential Manager.
- Sync engine with limits for every provider, and a runner that starts official CLIs in a restricted environment and
  never leaves a process behind.
- OpenCode Go: reads the 5-hour, weekly and monthly limits of each account.
- Tray icon with a small panel, main window, dark and light themes, and a choice of theme and
  language.
- Overview with one table: a row for each account, a column for each kind of limit, groups by what is left, and the
  recommended account on top. It says how many accounts can be used and when each used up one comes back. Each provider has its logo. Accounts can be added, renamed, paused,
  synced and deleted, also with the keyboard only.
- Manual accounts for Gemini on the web and any other provider, with the age of each value.
- Codex: reads the 5-hour and weekly limits through the official CLI, with a separate session for each account.
- Claude: reads the 5-hour and weekly limits that Claude Code gives to its status line. The change to its settings is
  shown first, keeps the current status line, and is undone when the account is deleted.
- Antigravity: reads the limit of each group of models through the official CLI, with the session that already exists.
- GitHub Copilot: reads the monthly credits through the official CLI, with a separate profile for each account.
- Alerts at 50, 75, 90 and 100% of use, when a limit that was almost used up starts again, when a session ends and when
  an account keeps failing. They appear in the overview and as grouped Windows notifications, with quiet hours.
- Windows installer for the current user, with the licences of every library. Uninstalling restores the settings of
  Claude Code and, if the user deletes the data, closes every session.
- Each account shows the official program that Argos runs, and warns when it changes.
- Insights: highest use by day, week and month, peak hours, times used up, an estimate with its range, a calendar of
  resets and renewals, spending by currency, and export to CSV and JSON without account names.
- Recommendation of an account for each kind of task, with the reason, from fixed rules on this PC.
- An account can be deleted even when its provider session cannot be closed.
- Command palette, optional start with Windows, and repair of damaged local data.
- Own window buttons, lists, switches and scroll bars, in neutral greys. Colour only warns.
- Optional updates: a daily check that the user accepts first, and installation after a click with a mandatory signature.

### Fixed
- Credentials that Windows brought back after their account was deleted are removed at the next start.
- A credential deleted while another one was written could come back.
- A backup can be restored while another program has the damaged file open for a moment.
