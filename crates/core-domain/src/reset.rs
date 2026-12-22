use time::{Date, Month, UtcDateTime};

/// Instant at which a window starts again.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reset {
    /// The instant, in UTC.
    pub at: UtcDateTime,
    /// How far the instant can be trusted.
    pub precision: ResetPrecision,
}

/// How far a reset instant can be trusted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResetPrecision {
    /// Reported by the provider or fixed by a documented rule.
    Exact,
    /// Derived or typed by the user.
    Approximate,
}

/// First instant of the next calendar month in UTC, the documented reset of Copilot credits.
/// `None` only at the end of the supported calendar.
#[must_use]
pub fn next_month_start(now: UtcDateTime) -> Option<UtcDateTime> {
    let year = match now.month() {
        Month::December => now.year() + 1,
        _ => now.year(),
    };
    let first = Date::from_calendar_date(year, now.month().next(), 1).ok()?;
    Some(first.midnight().as_utc())
}

#[cfg(test)]
mod tests {
    use time::macros::utc_datetime;

    use super::*;

    #[test]
    fn month_start_handles_edges() {
        for (now, expected) in [
            (
                utc_datetime!(2026-12-31 23:59:59),
                utc_datetime!(2027-01-01 0:00),
            ),
            (
                utc_datetime!(2028-02-29 12:00),
                utc_datetime!(2028-03-01 0:00),
            ),
            (
                utc_datetime!(2026-03-01 0:00),
                utc_datetime!(2026-04-01 0:00),
            ),
        ] {
            assert_eq!(next_month_start(now), Some(expected));
        }
        assert_eq!(next_month_start(UtcDateTime::MAX), None);
    }
}
