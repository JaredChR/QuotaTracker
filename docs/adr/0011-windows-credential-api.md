# ADR-0011: Direct use of the Windows API

Status: accepted with Phase 3, extended in Phase 4 · 2026-12-21

**Decision.** The `secrets` crate calls Credential Manager and the credential prompt through `windows-sys`. The
`cli-runner` crate does the same for Job Objects. `unsafe` is allowed only in three private modules: `secrets::store`,
`secrets::prompt` and `cli_runner::job`. Each block states why it is sound.

**Why not `keyring`.** The native prompt needs `unsafe` calls in any case, so `keyring` would add dependencies
without removing them. Direct calls also fix the entry as local to this computer.

**Why Job Objects.** They are the only way in which Windows ends a whole process tree for certain, also when this
app crashes. The standard library cannot create a process inside a job, so it starts suspended and its thread is
resumed through the documented Tool Help API.

**Consequences.** Secrets are limited to 2560 bytes. Other platforms need their own implementation. Windows
hides the prompt from UI automation, so showing it is a manual check:
`cargo run -p secrets --example prompt`.
