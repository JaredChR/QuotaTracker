# Argos · 2027-01-01

- Architecture: Tauri desktop, React UI, Rust sync engine and local SQLite. The separate Astro site
  on Vercel links to published GitHub installers (ADR-0021).
- [#16](https://github.com/JaredChR/QuotaTracker/issues/16): started from `main` at `e69073b`.
  [PR #18](https://github.com/JaredChR/QuotaTracker/pull/18) shipped as
  [v0.1.2](https://github.com/JaredChR/QuotaTracker/releases/tag/v0.1.2) at `2e828de`.
- Website: [PR #19](https://github.com/JaredChR/QuotaTracker/pull/19) from `main` at `1feb025`.
  Reviewed change: `62ae5c2`. Scope: release links, bilingual notes and tests.
- Check alerts on each sync signal; group within one check (ADR-0016). Drain final CLI output within
  existing limits. Polling intervals and provider concurrency are unchanged.
- Both regressions failed with the previous behavior and passed with the fix. Workspace tests, Clippy,
  formatting, architecture, desktop and site tests passed. Verified the updater signature, SHA-256,
  installation, webview and tray. Both download links per language target the 0.1.2 installer.
- Remaining verification: sync timing used synthetic accounts. If delays recur, distinguish provider
  response time from Windows notification delivery. Separate checks can produce separate notifications.

## Phone companion (0.2.0 candidate, local only)

- Started from `main` at `9aa06e8`, independent of PR #20. Published version: 0.1.2.
- ADR-0022: opt-in loopback server, HTTPS via user-managed Tailscale Serve, one browser approved
  in Settings. Current readings only. No provider requests from the phone.
- Requires an awake PC and a trusted hostname dedicated to Argos. Certificates publish DNS names.
  Sessions expire after at most 24 hours or on exit. Stop Serve before exiting.
- Last reviewed code: `537995a`. Review of `c3ab6bd` led to distinct model limits, browser
  unlinking and explicit Funnel consent guidance. Approval uses the code; login stays out of IPC.
- Local checks: 300 Rust tests including loopback pairing and revocation, 20 mobile and 130 desktop
  UI tests, both builds, Clippy, lint and synthetic Chrome views in both languages at 320–390 px.
- Final audit cleared local evaluation. Review repeated generic limit names, matching numbered accounts
  with desktop aliases and screen-reader focus on refresh before release.
- Built an unsigned local Windows x64 installer from `e5299a2` with temporary `0.2.0-beta.1`
  version fields. Packaged webview checks and SHA-256 copy verification passed.
- Pending: installation, real Serve access on both platforms, resource checks and owner review.
  No public release or network changes authorized.
