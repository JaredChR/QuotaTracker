# ADR-0018: Projection, advisor and export

Status: accepted · 2026-12-22 · "Advisor" and "Model" replaced by ADR-0020

**Context.** Phase 11 adds statistics, a projection, a recommendation, plans and an export. Each of them can easily say
more than the data does.

**Decision.**
- **Use** is the highest percentage of each day, week or month. Percentages of a limit that restarts several times a day
  cannot be added. A day without data is drawn as such. A count becomes a percentage only with the limit of that moment
  (migration 0003).
- **Projection** compares two rates, of the whole current period and of its last third, and adds the rounding error of
  the providers. The answer is a range. There is none when the values are older than 3 hours, when they cover less than
  30 minutes, or when it would reach more than 10 times the observed time.
- **Peak hours** count only an increase between values at most one hour apart. They come from the detailed values, which
  are kept for 90 days.
- **Advisor.** Fixed rules in `app-core`, in this order: preferred provider for the task, priority, recent values, lasts
  until its reset, more left (only between accounts of one provider), sooner reset. Percentages of two providers are
  never compared. It leaves out paused, unknown and used up accounts, and those below the reserve of the user. It says
  which rule decided. It does not claim that a model is better for a task: that preference belongs to the user.
- **Model.** A limit of a whole product does not say which models it has, so choosing a model leaves only accounts whose
  limits name it.
- **Plans** are typed by the user. Money is stored in the smallest unit, and currencies are never added together.
- **Export** writes a new file in Downloads, without a dialog, which would need another native dependency. Accounts
  appear as a provider and a number, because a name can be an address. CSV texts cannot start a formula.

**Consequences.** No new dependency and no new network access. The charts are drawn with HTML, with a table for each.

**Update (2026-12-26).** The projection also uses the length of the limit. A period starts with nothing used, so its whole use
counts, also what happened before the first value that Argos saw. For weekly and monthly limits the recent rate covers at
least one day, so that a busy afternoon is not taken for the rate of a week. When a limit lasts, the answer says what
would be left at the reset, at least. Times on screen are rounded to the half hour, and to the day when they are further
than tomorrow.

**Update (2026-12-27).** An inferred start can inform the rate but cannot supply the 30 minutes of observations
or extend the tenfold horizon. The first and last timestamps of a compressed reading count as observations.
An earlier clock reading or a change in capacity breaks the series for rates and hourly increases. A monthly
start uses the same day of the preceding month, capped at its last day. An elapsed estimate is withdrawn.
When half-hour rounding would cross midnight or put the estimate in the past, the display uses a finer interval.

The chart and the count of exhausted periods use the same selected buckets. Only a recovery or a passed reset
can separate two observations of an exhausted quota. Migration 0005 repairs daily aggregates using retained detail
and assigns distinct Copilot keys for credits and requests. Older files recorded only the latest unit per window;
changes of unit before the upgrade cannot be reconstructed. The SQLite schema is unchanged.
