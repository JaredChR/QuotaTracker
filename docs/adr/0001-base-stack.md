# ADR-0001: Base stack

Status: accepted at Gate 2 · 2026-12-21

**Context.** The app lives in the tray all day on Windows 11, with macOS and Linux possible later.

**Decision.** Rust 2024 edition, Tauri 2.13, Tokio, Reqwest with rustls, SQLx 0.9 with SQLite, `keyring` 4,
`secrecy`, `zeroize`, Tracing. React, strict TypeScript, Vite, Tailwind, Radix, Lucide. No chart library
in v1. Tauri 3 is in alpha and is not used. Minimum Rust is 1.94, required by SQLx.

All Rust crates checked are MIT and/or Apache-2.0. Backoff and minimum intervals live in our
scheduler, so `governor` is not added.

**Consequences.** WebView2 dominates memory when a window is open, so windows are created on demand.
IPC type generation is chosen in Phase 1; `tauri-specta` 2 is still a release candidate.
