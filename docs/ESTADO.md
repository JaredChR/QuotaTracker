# Argos · 2027-01-01

- Tauri on Windows, React, Rust sync engine and local SQLite. The separate Astro site links to
  GitHub installers (ADR-0021). The last published desktop release is 0.1.2 at `2e828de` (#18).
- [PR #21](https://github.com/JaredChR/QuotaTracker/pull/21), 0.2.0, started from `main` at
  `9aa06e8`. Last reviewed implementation: `9883933`. PR #20 is independent.
- ADR-0022: opt-in loopback listener, user-managed HTTPS through Tailscale Serve. Approve one
  browser for up to 24 hours. Account and model names require consent for each session. The
  page reads saved quotas while visible; provider schedules and credentials stay on Windows.
- Requires an awake PC and a trusted, dedicated HTTPS hostname. Certificates publish DNS names.
  Keep `:8444/` in the address. Stop Serve before exiting. Never pair through a shared hostname.
- Local checks: Rust workspace and desktop regressions, Clippy, loopback pairing and revocation,
  27 phone and 134 desktop UI tests. Synthetic Chrome views at 320–1200 px loaded all six SVGs.
- Pending: packaged app and installation checks, signed release and website links. Physical
  installation on both mobile platforms and screen-reader focus during refresh remain unverified.
