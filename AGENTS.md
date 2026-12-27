# Instructions for agents

Current stage: **implementation, Phase 12 of `docs/implementation-plan.md`.** The owner reviews each phase
before the next one starts.
Speak Spanish with the owner. Code, commits and technical docs are in English. UI strings are en/es.

## Non-negotiable rules

1. Never invent endpoints, limits, fields or features. Cite a URL and date, or write `UNVERIFIED`.
2. Unknown quota is `Unknown`, never 0% or 100%.
3. Do not add or compare metrics that are not equivalent. Count shared limits once.
4. No secret in SQLite, logs, config, fixtures or the frontend. Secrets never cross IPC.
5. Never read token files of other apps, and never read browser cookies.
6. Undocumented endpoints are forbidden (ADR-0005). So is embedded login (ADR-0006).
7. Never disable TLS or another protection to make something work.
8. The app observes. It never switches accounts, spends quota without notice or evades limits.
9. No administrator rights, telemetry, remote backend or Electron.
10. Tests never use real accounts, quota or credentials.

## Structure

`crates/` Rust workspace · `apps/desktop` Tauri and React · `docs/` design and `docs/adr` ·
`site/` static website, see ADR-0021 ·
`spikes/` disposable experiments; never import from it. See `docs/architecture.md`.

## Adding a provider

Follow "Adding a provider" in `docs/provider-integrations.md`.

## Commands

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
node scripts/check-architecture.mjs
cargo deny check
cargo audit
pnpm --dir apps/desktop lint
pnpm --dir apps/desktop typecheck
pnpm --dir apps/desktop test
pnpm --dir apps/desktop tauri dev
pnpm --dir site dev
pnpm --dir site build
pnpm --dir site test
node scripts/build-installer.mjs
node scripts/smoke-packaged.mjs target/release/argos-desktop.exe
pwsh scripts/smoke-shell.ps1 target/release/argos-desktop.exe
```

After changing a query or a migration, update the offline metadata (needs `sqlx-cli` and a `DATABASE_URL` that
points to a scratch SQLite file):

```
sqlx database create
sqlx migrate run --source crates/storage/migrations
cargo sqlx prepare --workspace
```

Never edit a migration that was part of a release.

## Conventions

Conventional Commits. No `unwrap` outside tests. Parameterised SQL only. Every external process goes through
`cli-runner`; every request goes through the allowlisted client.

## Needs an ADR

New dependency with network, native or unsafe code; stack or schema direction changes; changes to
performance budgets; a new crate.

## Needs owner approval

New data source class, reading files of another app, provider terms that are ambiguous, publishing,
releases, signing keys, anything that spends quota or money.
