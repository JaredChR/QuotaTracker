# ADR-0009: IPC types and frontend tooling

Status: accepted with Phase 1 · 2026-12-21

**IPC types.** `ts-rs` generates TypeScript from the Rust DTOs during `cargo test`; CI fails if the
committed files differ. It is a development dependency, so nothing reaches the shipped binary.
`tauri-specta` 2 was rejected because it is still a release candidate.

**Permissions.** `build.rs` declares every IPC command. Tauri then denies each one unless a capability
allows it, and the isolation frame keeps a second list.

**Versions.** TypeScript stays on 6.0 because `typescript-eslint` does not accept 7. ESLint stays on 9, which
npm marks as deprecated, because `eslint-plugin-jsx-a11y` does not accept 10. Review both when the
plugins are updated.

**Translations.** i18next with its built-in plural rules and `{{name}}` placeholders. The ICU plugin was
dropped: its current release does not accept the current `intl-messageformat`.
