# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow SemVer.

## [Unreleased]

## [0.2.0] - 2027-01-01

### Added
- Experimental phone access: read saved quotas on your private Tailscale network. The PC must stay awake.
  Installation on both mobile platforms is still under evaluation.
- Pair one browser in Settings → Phone. Compare eight digits, decide whether to share account and model names,
  and unlink at any time. Approval lasts up to 24 hours or until Argos exits.
- Step-by-step setup for Android and iPhone. Use a dedicated HTTPS hostname and keep port `:8444` in the URL.

## [0.1.2] - 2027-01-01

### Fixed
- Argos checks for alerts as soon as a sync saves a reading. A drop from 55% to 35% remaining
  triggers the 50% alert once, without waiting another 20 seconds to group notifications.
- Sync all no longer stalls when a Codex or Copilot process fills its output pipe while closing.

## [0.1.1] - 2026-12-27

### Added
- A notification of Windows about one account opens that account.

### Changed
- History, projection and alerts read less from the database, and several changes in a row refresh the windows once.
- The estimate needs readings of the same period over at least 30 minutes, and disappears when they are old.
- Pausing also cancels the checks that were waiting, and Argos starts paused if it cannot read that setting.
- After a long time without a connection, Argos notices that it is back in 15 minutes at most instead of 60.
- Accepting the daily check for new versions looks at once instead of within an hour.

### Fixed
- A new version that was found is still offered after Argos starts again, instead of saying that it is up to date.
- The highest use of a day compares percentages, also when the size of the limit changes that day.
- A limit that is used up is counted once for each period.
- The main window and the tray panel fit small screens and high scaling.
- A failed read of the accounts keeps what was open, and no value outlives its reset.

## [0.1.0] - 2026-12-26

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
- Two pages, Quotas and Settings. Quotas has a row for each account, always in the same order, with the limit that stops it
  first and its reset. The tray panel has the same rows, and opens the account that is clicked.
- An account opens next to the list, in three views: limits, history, and account with its subscription and connection.
- Accounts can be added in a dialog of two steps, renamed, paused, synced and deleted, also with the keyboard only.
- Manual accounts for Gemini on the web and any other provider, with the age of each value.
- Codex: reads the 5-hour and weekly limits through the official CLI, with a separate session for each account.
- Claude: reads the 5-hour and weekly limits with the `/usage` command of Claude Code, with the session that already
  exists. It works however Claude is used, and changes no settings.
- Antigravity: reads the limit of each group of models through the official CLI, with the session that already exists.
- GitHub Copilot: reads the monthly credits through the official CLI, with a separate profile for each account.
- Alerts when 50, 25 or 10% of a limit is left and when it is used up, when a limit that was almost used up starts again, when a session ends and when
  an account keeps failing. They appear in a bell on the top bar and as grouped Windows notifications, with quiet hours.
  They can be marked as seen, one or all, without clearing them.
- A 12 or 24-hour clock.
- Filters by limit, provider and what is left.
- Accounts of one provider sync at once, and each one shows its new values as soon as it answers.
- Larger text, percentages, bars and buttons. Our own lists, check boxes, switches, calendar and hours.
- Windows installer for the current user, with the licences of every library. If the user deletes the data,
  uninstalling closes every session.
- Each account shows the official program that Argos runs, and warns when it changes.
- History of each account: highest use by day, week and month, peak hours, times used up and an estimate with its range.
  Settings adds up the spending by currency and exports to CSV and JSON without account names.
- An account can be deleted even when its provider session cannot be closed.
- A search for accounts and actions, where the shortcuts also work, optional start with Windows, and repair of damaged local data.
- One bar with the pages and our own window buttons, and our own lists, switches and scroll bars, in neutral greys.
- Optional updates: a daily check that the user accepts first, and installation after a click with a mandatory signature.

### Fixed
- Credentials that Windows brought back after their account was deleted are removed at the next start.
- An official program that is slow or locked for a moment, for example when Windows starts, is tried again alone.
- GitHub Copilot is found when `winget` could not make a link to it.
- Deleting the data when uninstalling also deletes the keys if the database is damaged.
- An interrupted backup is never offered, and a wrong waiting time of a provider never stops an account for over a day.
- A sign-in can be cancelled from its first moment.
- A credential deleted while another one was written could come back.
- A backup can be restored while another program has the damaged file open for a moment.
