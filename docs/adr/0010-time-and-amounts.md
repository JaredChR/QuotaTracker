# ADR-0010: Time library, amounts and stored queries

Status: accepted with Phase 2 · 2026-12-21

**Time.** `time` instead of `chrono`: RUSTSEC-2026-0543 marks `chrono` as unmaintained. The domain never reads
the clock; callers pass the current instant.

**Amounts.** Integers in millionths instead of a decimal library. They map directly to SQLite and need no extra
dependency. Provider numbers are rounded once, on entry.

**Queries.** SQLx macros check each query against the migrations at build time. The metadata in `.sqlx` lets
the project build without a database, and CI fails when it is out of date.
