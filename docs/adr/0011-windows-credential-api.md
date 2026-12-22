# ADR-0011: Direct use of the Windows credential API

Status: accepted with Phase 3 · 2026-12-21

**Decision.** The `secrets` crate calls Credential Manager and the credential prompt through `windows-sys`. It is
the only crate where `unsafe` is allowed, in two private modules, and each block states why it is sound.

**Why not `keyring`.** The native prompt needs `unsafe` calls in any case, so `keyring` would add dependencies
without removing them. Direct calls also fix the entry as local to this computer.

**Consequences.** Secrets are limited to 2560 bytes. Other platforms need their own implementation. Windows
hides the prompt from UI automation, so showing it is a manual check:
`cargo run -p secrets --example prompt`.
