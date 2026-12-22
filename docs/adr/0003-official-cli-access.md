# ADR-0003: Provider access through official CLIs (D1)

Status: accepted by the owner · 2026-12-21

**Options.** (a) forbid; (b) read token files; (c) run the official CLI; (d) own login.

**Decision.** (c) for Codex, Copilot and Antigravity, with a separate profile and login per Codex and
Copilot account. The app never reads tokens. Google prohibits token use outside its runtime, and (b)
would also need undocumented endpoints.

**Consequences.** CLIs must be installed. Syncs are slow (2-9 s start-up seen across CLIs) and run one at a
time. Copilot needs `gh` hidden from the child process; `COPILOT_HOME` alone was shown not to isolate.
Antigravity supports one account and needs `agy` 1.6.1 or later: 1.5.7 hung without a console, 1.6.1 does not.
