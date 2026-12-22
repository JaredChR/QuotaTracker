# ADR-0017: Automatic updates

Status: proposed, waits for the owner · 2026-12-22

**Context.** ADR-0008 chose the Tauri updater with its own signing key. The key identifies every future version: whoever
has it can install programs on each computer with the app, and losing it ends the updates. Creating it, keeping it and
publishing releases are decisions of the owner. So Phase 10 does not include the updater.

**Proposal.**
- `tauri-plugin-updater` 2 with one address: `latest.json` of the latest release on GitHub. It adds `github.com` and
  the host of its downloads to the network surface.
- The app asks once a day, off until the user accepts it, and never installs without a click.
- The owner creates the key with a password on their own computer (`pnpm tauri signer generate`), keeps an offline copy,
  and adds it to a protected GitHub environment. Only the public half is in the repository.
- Before the first release: test that a changed installer and one signed with another key are refused.

The first version is 0.1.0 (decided by the owner on 2026-12-22).

**Until then.** The user downloads each new installer. It keeps the data and the connection with Claude Code (tested).
