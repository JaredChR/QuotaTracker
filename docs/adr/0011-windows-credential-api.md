# ADR-0011: Direct use of the Windows API

Status: accepted with Phase 3, extended in Phases 4 and 7 · 2026-12-21

**Decision.** The `secrets` crate calls Credential Manager and the credential prompt through `windows-sys`. The
`cli-runner` crate does the same for Job Objects. `unsafe` is allowed only in three private modules: `secrets::store`,
`secrets::prompt` and `cli_runner::job`. Each block states why it is sound.

**Why not `keyring`.** The native prompt needs `unsafe` calls in any case, so `keyring` would add dependencies
without removing them. Direct calls also fix the entry as local to this computer.

**Why Job Objects.** They are the only way in which Windows ends a whole process tree for certain, also when this
app crashes. The standard library cannot create a process inside a job, so it starts suspended and its thread is
resumed through the documented Tool Help API.

**Simultaneous use of Credential Manager.** Windows can undo a deletion that it reported as done when another write
happens at the same time. Measured on Windows 11 build 26300 on 2026-12-21 (`spikes/credrace`): 20 of 160 deletions came
back with four threads, and none when a lock allowed one call at a time. The crate therefore holds a lock during each
call, and checks each write and each deletion. Another program can still cause it: with three processes writing
without pause, 3 of about 2000 deletions came back after the check (residual risk R9).

**Entries without an account.** At start-up the app lists its entries and deletes those whose account no longer
exists. It lists the entries first and the accounts second, so an account that is being added is safe. If the
accounts cannot be read, nothing is deleted. The app, the developer command and the tests use different entry names,
so none can delete the entries of another.

**Consequences.** Secrets are limited to 2560 bytes. Other platforms need their own implementation. Windows
hides the prompt from UI automation, so showing it is a manual check:
`cargo run -p secrets --example prompt`.
