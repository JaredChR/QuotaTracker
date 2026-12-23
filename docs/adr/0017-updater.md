# ADR-0017: Automatic updates

Status: accepted by the owner, who created the key · 2026-12-22

**Context.** ADR-0008 chose the Tauri updater with its own signing key. Whoever has the key can install programs on each
computer with the app, and losing it ends the updates.

**Decision.**
- `tauri-plugin-updater` 2 asks one address: `latest.json` of the latest release of this repository. The app asks the
  user once whether to look every day; until then, and after a "no", it only looks when the user clicks.
- It never installs without a click.
- The signature must be of the owner's key and must include the version (`requireSignedVersion`). `latest.json` itself is
  not signed, so without this an old installer could pass as a new one.
- `latest.json` cannot choose the address either: only releases of this repository, over HTTPS, and only redirects to the
  two hosts from which GitHub serves them.
- The page has no access to the plugin. It has four commands, without parameters except on or off.
- GitHub builds without secrets. A second job, which needs the approval of the owner, signs the finished installer and
  makes a draft. The owner publishes it. See `docs/releasing.md`.

**Alternatives.** Signing only on the computer of the owner keeps the key out of GitHub, but each release then depends on
that computer and on doing every step right by hand. Building and signing in one job would show the key to the code of
every dependency.

**Consequences.** New dependencies with network and native code: the plugin, `minisign-verify` and `ring`. New hosts:
`github.com`, `release-assets.githubusercontent.com` and `objects.githubusercontent.com`; GitHub sees the IP address.
Windows still warns about the first installation, because this signature is not Authenticode.

The first version is 0.1.0 (decided by the owner on 2026-12-22).

Sources (2026-12-22): source code of `tauri-plugin-updater` 2.14.1 · https://v2.tauri.app/plugin/updater/ · the redirect of
a public GitHub release.
