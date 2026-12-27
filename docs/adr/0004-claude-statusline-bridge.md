# ADR-0004: Claude usage through the status line

Status: replaced by ADR-0019 · accepted by the owner on 2026-12-21

**Context.** Anthropic does not permit third-party apps to offer Claude.ai login or handle its
credentials. The status line receives official usage percentages and costs no tokens.

**Decision.** A small bridge binary stores only `rate_limits`. No active polling and no `/usage` probe.

**Consequences.** Data is fresh only while Claude Code is in use; the UI must show its age. The app edits
one key in the user's `settings.json`, with preview, consent, backup and restore.
