# ADR-0008: Licence and distribution (D6)

Status: accepted by the owner · 2026-12-21

**Decision.** `MIT OR Apache-2.0`. Per-user NSIS installer without administrator rights. Tauri updater with
its own signing key. First releases have no Authenticode signature; then apply to SignPath Foundation.

**Alternatives.** Azure Artifact Signing costs about 9.99 USD a month, and individuals must be in the USA
or Canada. OV certificates cost 150-300 USD a year plus hardware. Microsoft Store signs MSIX for free,
but running external CLIs from MSIX is `UNVERIFIED`.

**Consequences.** SmartScreen warns at first; the README explains it without telling users to disable
protection. With SignPath, the visible publisher is SignPath Foundation. The updater private key needs an
offline backup.

Sources (2026-12-21): https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options ·
https://signpath.org/terms · https://v2.tauri.app/distribute/windows-installer/ · https://v2.tauri.app/plugin/updater/
