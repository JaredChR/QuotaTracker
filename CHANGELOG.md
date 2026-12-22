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
