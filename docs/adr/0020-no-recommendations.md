# ADR-0020: No recommendations

Status: accepted by the owner · 2026-12-26 · replaces the "Advisor" and "Model" parts of ADR-0018

**Context.** The overview put a recommended account above what is left, and needed a reason, tasks, a model, a reserve and
a priority to explain it. The owner found it noisy and wants to see quota and resets at a glance.

**Decision.** Argos shows data and does not say which account to use. The advisor leaves the page, the tray panel, the
settings, IPC (`recommend`, `get_advisor`, `set_advisor`, `set_account_rule`), the capabilities, the isolation list and
`app-core`. Accounts keep a fixed order, by provider and name. The projection stays, because it is an estimate about one
limit and not advice.

**Consequences.**
- The table `account_rule` and the setting `advisor` stay in the file, unused. Dropping them would need a migration that
  destroys what the user typed. Deleting an account still deletes its rule.
- Nothing calculates in the background which account is better.
- To bring it back, start from the last commit before this decision.
