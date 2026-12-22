# ADR-0006: No embedded webview login (D3)

Status: accepted by the owner · 2026-12-21

**Decision.** The app never opens a provider login in its own webview. Sign-in happens in the default
browser or in the official CLI.

**Why.** Only Gemini web would benefit, and the app would then hold a complete Google session.
