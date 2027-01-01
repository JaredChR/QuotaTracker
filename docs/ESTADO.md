# Argos 0.1.2 · 2027-01-01

- Architecture: Tauri desktop, React UI, Rust sync engine and local SQLite. The separate Astro site
  on Vercel links to published GitHub installers (ADR-0021).
- [#16](https://github.com/JaredChR/QuotaTracker/issues/16): started from `main` at `e69073b`.
  [PR #18](https://github.com/JaredChR/QuotaTracker/pull/18) shipped as
  [v0.1.2](https://github.com/JaredChR/QuotaTracker/releases/tag/v0.1.2) at `2e828de`.
- Website: [PR #19](https://github.com/JaredChR/QuotaTracker/pull/19) from `main` at `1feb025`.
  Last reviewed change: `62ae5c2`. Scope: release links, bilingual notes and tests.
- Check alerts on each sync signal; group within one check (ADR-0016). Drain final CLI output within
  existing limits. Polling intervals and provider concurrency are unchanged.
- Both regressions failed with the previous behavior and passed with the fix. Workspace tests, Clippy,
  formatting, architecture, desktop and site tests passed. Verified the updater signature, SHA-256,
  installation, webview and tray. Both download links per language target the 0.1.2 installer.
- Remaining verification: sync timing used synthetic accounts. If delays recur, distinguish provider
  response time from Windows notification delivery. Separate checks can produce separate notifications.
