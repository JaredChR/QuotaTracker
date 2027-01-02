# Argos · 2027-01-01

- Tauri on Windows, React, Rust sync engine and local SQLite. The separate Astro site links to
  GitHub installers (ADR-0021). The last published desktop release is
  [0.2.0](https://github.com/JaredChR/QuotaTracker/releases/tag/v0.2.0) at `081da18` (#21).
- [PR #21](https://github.com/JaredChR/QuotaTracker/pull/21), 0.2.0, started from `main` at
  `9aa06e8`. Reviewed implementation and setup instructions through `61d409b`. PR #20 is independent.
- ADR-0022: opt-in loopback listener, user-managed HTTPS through Tailscale Serve. Approve one
  browser for up to 24 hours. Account and model names require consent for each session. The
  page reads saved quotas while visible; provider schedules and credentials stay on Windows.
- Requires an awake PC and a trusted, dedicated HTTPS hostname. Certificates publish DNS names.
  Keep `:8444/` in the address. Stop Serve before exiting. Never pair through a shared hostname.
- Local checks: Rust workspace and desktop regressions, Clippy, loopback pairing and revocation,
  27 phone and 134 desktop UI tests. Synthetic Chrome views at 320–1200 px loaded all six SVGs.
- Upgraded the local beta to 0.2.0. All 15 packaged checks passed before and after installation.
  Tray working set: 17.4 MB; dashboard process tree: 214.3 MB private; idle CPU: 0% in the sample.
- The signed installer matched its checksum and updater signature, and passed the same 15 checks
  once installed. The website change for 0.2.0 started from `main` at `081da18`.
- Pending: physical installation on both mobile platforms and screen-reader focus during refresh
  remain unverified.
