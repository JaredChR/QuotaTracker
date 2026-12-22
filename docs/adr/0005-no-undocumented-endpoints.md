# ADR-0005: No undocumented endpoints in v1 (D2)

Status: accepted by the owner · 2026-12-21

**Decision.** Adapters use documented interfaces only. The `Undocumented` class exists in the taxonomy,
but adapters and the database reject it.

**Consequences.** Some metrics stay manual, such as Gemini web. Any exception needs owner approval, a new
ADR and a visible notice in the UI.
