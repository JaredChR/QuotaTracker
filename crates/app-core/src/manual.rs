use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, QuotaMeasurement, QuotaWindow, Reading, Reset,
    ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey, WindowKind,
};
use time::{Duration, UtcDateTime};

/// A typed value describes the moment in which it was read, so it gets old soon.
const LONGEST_VALIDITY: Duration = Duration::DAY;

/// Limits that the user can record.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ManualWindow {
    /// Five hours.
    FiveHours,
    /// Seven days.
    Weekly,
    /// One month.
    Monthly,
}

/// What the user read in the page of the provider.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ManualEntry {
    /// The limit.
    pub window: ManualWindow,
    /// Percentage left.
    pub percent_left: u8,
    /// When the limit starts again, if the page says so.
    pub resets_at: Option<UtcDateTime>,
}

/// The typed values cannot be right.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum InvalidManual {
    /// There is no value, or one limit has two.
    #[error("each limit needs one value")]
    Windows,
    /// The percentage is over 100.
    #[error("the percentage is not valid")]
    Percent,
    /// The reset is in the past, or later than the limit lasts.
    #[error("the reset is not possible for this limit")]
    Reset,
}

impl From<DomainError> for InvalidManual {
    fn from(_: DomainError) -> Self {
        Self::Percent
    }
}

impl ManualWindow {
    const fn describe(self) -> (&'static str, WindowKind, Duration) {
        match self {
            Self::FiveHours => (
                "manual/300",
                WindowKind::Rolling { minutes: 300 },
                Duration::hours(5),
            ),
            Self::Weekly => ("manual/weekly", WindowKind::Weekly, Duration::days(7)),
            Self::Monthly => ("manual/monthly", WindowKind::Monthly, Duration::days(31)),
        }
    }
}

/// Turns typed values into measurements, marked as manual and with an approximate reset.
///
/// # Errors
/// Fails when a value cannot be right. Nothing is corrected silently.
pub fn manual_measurements(
    account: AccountId,
    entries: &[ManualEntry],
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, InvalidManual> {
    let repeated = |i: usize| entries[..i].iter().any(|e| e.window == entries[i].window);
    if entries.is_empty() || (0..entries.len()).any(repeated) {
        return Err(InvalidManual::Windows);
    }
    entries
        .iter()
        .map(|entry| {
            let (key, kind, length) = entry.window.describe();
            let remaining = Amount::from_f64(entry.percent_left.into())?;
            let reading = Reading::new(
                Unit::Percent,
                Amounts {
                    remaining: Some(remaining),
                    ..Amounts::default()
                },
            )?;
            let reset = match entry.resets_at {
                None => Known::Unknown(UnknownReason::NotReported),
                Some(at) if at > now && at <= now.saturating_add(length) => Known::Known(Reset {
                    at,
                    precision: ResetPrecision::Approximate,
                }),
                Some(_) => return Err(InvalidManual::Reset),
            };
            let window = QuotaWindow {
                key: WindowKey::new(key)?,
                kind,
                scope: Scope::Product,
                unit: Unit::Percent,
                pool: None,
            };
            let validity = Validity::new(now, now.saturating_add(length.min(LONGEST_VALIDITY)))?;
            Ok(QuotaMeasurement::new(
                account,
                window,
                Known::Known(reading),
                reset,
                SourceClass::Manual,
                validity,
            )?)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use core_domain::Freshness;

    use super::*;

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    fn entry(window: ManualWindow, percent_left: u8, reset: Option<Duration>) -> ManualEntry {
        ManualEntry {
            window,
            percent_left,
            resets_at: reset.map(|d| NOW + d),
        }
    }

    fn build(entries: &[ManualEntry]) -> Result<Vec<QuotaMeasurement>, InvalidManual> {
        manual_measurements(AccountId::new(uuid::Uuid::nil()), entries, NOW)
    }

    #[test]
    fn typed_values_are_manual_approximate_and_get_old() {
        let all = build(&[
            entry(ManualWindow::FiveHours, 0, None),
            entry(ManualWindow::Weekly, 60, Some(Duration::days(7))),
        ])
        .unwrap();
        assert!(all.iter().all(|m| m.source() == SourceClass::Manual));
        assert!(all[0].current(NOW).unwrap().is_exhausted());
        assert_eq!(
            all[1].reset().known().map(|r| r.precision),
            Some(ResetPrecision::Approximate)
        );
        assert_eq!(all[0].freshness(NOW + Duration::hours(6)), Freshness::Stale);
        assert_eq!(all[1].freshness(NOW + Duration::hours(6)), Freshness::Fresh);
        assert_eq!(
            all[1].freshness(NOW + Duration::hours(25)),
            Freshness::Stale
        );
    }

    #[test]
    fn impossible_values_are_refused() {
        use ManualWindow::{FiveHours, Monthly, Weekly};
        let hours = |h| Some(Duration::hours(h));
        assert_eq!(build(&[]), Err(InvalidManual::Windows));
        assert_eq!(
            build(&[entry(Weekly, 1, None), entry(Weekly, 2, None)]),
            Err(InvalidManual::Windows)
        );
        assert_eq!(
            build(&[entry(Monthly, 101, None)]),
            Err(InvalidManual::Percent)
        );
        for (window, reset) in [
            (Weekly, hours(0)),
            (Weekly, hours(-1)),
            (FiveHours, hours(6)),
            (Weekly, hours(24 * 8)),
        ] {
            assert_eq!(build(&[entry(window, 5, reset)]), Err(InvalidManual::Reset));
        }
    }
}
