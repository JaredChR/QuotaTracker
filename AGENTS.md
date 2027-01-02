# Instructions for agents

Current stage: **local evaluation, Phase 13 of `docs/implementation-plan.md`.** The owner reviews each phase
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
node --test apps/desktop/phone/test/logic.mjs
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

Phone tests use loopback with simulated Serve headers. Do not enable Tailscale Serve or Funnel for tests.
The phone page is embedded in Rust; rebuild the desktop binary after editing `apps/desktop/phone/`.

## Conventions

Conventional Commits. No `unwrap` outside tests. Parameterised SQL only. Every external process goes through
`cli-runner`; every request goes through the allowlisted client.

## Needs an ADR

New dependency with network, native or unsafe code; stack or schema direction changes; changes to
performance budgets; a new crate.

## Needs owner approval

New data source class, reading files of another app, provider terms that are ambiguous, publishing,
releases, signing keys, anything that spends quota or money.

## Starting and closing a change

**When you start**, read `docs/ESTADO.md` and review only what relates to the task and
what changed since the last reviewed commit (`git log <commit>..HEAD`). Do not
audit the whole project unless the owner asks or the documentation no longer matches
the code. If the file does not exist, create a short one with verified facts only.

**When you finish**, before calling the task closed:

1. Update `docs/ESTADO.md`, one page at most: architecture, version, risks, pending work
   and last reviewed commit. Record the `main` commit the change started from and the
   PR number if there is one, because the branch hash may disappear when merging.
2. If there was an important decision, write an ADR in `docs/adr/` with the reason and what
   was discarded.
3. Explain in the PR, or in the commit if there is no PR, the cause, the solution and
   the tests you ran with their results. Link the issue if there is one.
4. Change this file only if the way to run, test or publish changed, or if you found a
   trap another agent should know about.
5. If you have the `jcr` MCP and the project has an entry there, update its next step
   and log. Mark a task as done only if the owner confirms it. If the MCP is not
   available, say so in the final summary.

Documentation changes go in the same branch as the code. These rules do not
authorize pushing, merging or publishing.

This repository is public: keep personal data, private paths, credentials and
unfixed security flaws out of these files. Report those flaws to the owner in
private.
