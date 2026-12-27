# ADR-0002: Workspace granularity

Status: accepted at Gate 2 · 2026-12-21

**Decision.** Crates follow trust and I/O boundaries: `core-domain`, `app-core`, `storage`, `secrets`,
`cli-runner`, `providers`, `statusline-bridge` (removed by ADR-0019), `apps/desktop`. All providers share one crate, with one
module each.

**Why.** Five provider crates would add build time and boilerplate. Isolation at run time comes from the
trait, the per-account context and the circuit breaker, not from crate boundaries.

**Consequences.** A visibility test prevents one provider module from importing another. Split the crate
if a provider needs a heavy dependency.
