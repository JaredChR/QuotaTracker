# ADR-0007: Secret handling

Status: accepted at Gate 2 · 2026-12-21

**Decision.** The only secret the app owns is the OpenCode API key. It is entered in a native Windows
prompt opened by Rust, stored in Windows Credential Manager, and used only inside the HTTP client.
SQLite stores a random reference. CLI sessions stay in stores owned by each CLI; Codex is forced to
keyring mode.

**Why not a web form.** A field in the webview would put the key inside the frontend.

**Consequences.** Other platforms need their own prompt. Credentials are not part of backups.
