use time::{Duration, UtcDateTime};

use crate::{
    AccountId, Amount, DomainError, Known, QuotaWindow, Reset, Scope, Unit, UnknownReason,
};

/// Clock differences up to this size are normal; larger ones mean the clock was changed.
const CLOCK_TOLERANCE: Duration = Duration::minutes(5);

/// Amounts as a provider reports them, before validation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Amounts {
    /// Quantity already spent.
    pub used: Option<Amount>,
    /// Size of the limit.
    pub limit: Option<Amount>,
    /// Quantity left.
    pub remaining: Option<Amount>,
}

/// Validated amounts in one unit. At least one is present; `None` means "not reported".
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reading {
    unit: Unit,
    amounts: Amounts,
}

impl Reading {
    /// Validates amounts and derives what follows from them.
    ///
    /// # Errors
    /// Fails when there is no used or remaining amount, or when a percentage is not consistent.
    /// Values are rejected, never clamped.
    pub fn new(unit: Unit, amounts: Amounts) -> Result<Self, DomainError> {
        let amounts = if unit == Unit::Percent {
            percent(amounts)?
        } else {
            counted(amounts)?
        };
        Ok(Self { unit, amounts })
    }

    /// The amounts, including derived ones.
    #[must_use]
    pub const fn amounts(&self) -> Amounts {
        self.amounts
    }

    /// Unit of every amount.
    #[must_use]
    pub const fn unit(&self) -> &Unit {
        &self.unit
    }

    /// Percentage left, or `None` when the limit is not known.
    #[must_use]
    pub fn percent_left(&self) -> Option<Amount> {
        self.amounts.remaining?.percent_of(self.amounts.limit?)
    }

    /// Whether nothing is left. False when the remaining amount is not known.
    #[must_use]
    pub fn is_exhausted(&self) -> bool {
        self.amounts.remaining == Some(Amount::ZERO)
    }
}

fn percent(
    Amounts {
        used,
        limit,
        remaining,
    }: Amounts,
) -> Result<Amounts, DomainError> {
    let hundred = Amount::HUNDRED;
    if [used, remaining].into_iter().flatten().any(|a| a > hundred)
        || limit.is_some_and(|l| l != hundred)
    {
        return Err(DomainError::InvalidPercent);
    }
    let (used, remaining) = match (used, remaining) {
        (Some(used), None) => (used, hundred.saturating_sub(used)),
        (None, Some(remaining)) => (hundred.saturating_sub(remaining), remaining),
        (Some(used), Some(remaining)) => {
            // Providers round each side on its own, so the sum may be off by one point.
            let sum = used.micros() + remaining.micros();
            if (sum - hundred.micros()).abs() > 1_000_000 {
                return Err(DomainError::InvalidPercent);
            }
            (used, remaining)
        }
        (None, None) => return Err(DomainError::EmptyReading),
    };
    Ok(Amounts {
        used: Some(used),
        limit: Some(hundred),
        remaining: Some(remaining),
    })
}

fn counted(mut amounts: Amounts) -> Result<Amounts, DomainError> {
    match amounts {
        Amounts {
            used: None,
            remaining: None,
            ..
        } => return Err(DomainError::EmptyReading),
        // Spending beyond the limit leaves nothing, not a negative amount.
        Amounts {
            used: Some(used),
            limit: Some(limit),
            remaining: None,
        } => {
            amounts.remaining = Some(limit.saturating_sub(used));
        }
        _ => {}
    }
    Ok(amounts)
}

/// Where a number comes from. Undocumented sources are not representable (ADR-0005).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SourceClass {
    /// Documented by the provider.
    Official,
    /// Read from local, documented files.
    Local,
    /// Computed by the app.
    Estimated,
    /// Typed by the user.
    Manual,
}

/// Period in which a measurement counts as recent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Validity {
    observed_at: UtcDateTime,
    stale_after: UtcDateTime,
}

impl Validity {
    /// Builds the period.
    ///
    /// # Errors
    /// Fails when it ends before it starts.
    pub fn new(observed_at: UtcDateTime, stale_after: UtcDateTime) -> Result<Self, DomainError> {
        if stale_after < observed_at {
            return Err(DomainError::InvalidValidity);
        }
        Ok(Self {
            observed_at,
            stale_after,
        })
    }

    /// When the provider reported the value.
    #[must_use]
    pub const fn observed_at(&self) -> UtcDateTime {
        self.observed_at
    }

    /// When the value stops being recent.
    #[must_use]
    pub const fn stale_after(&self) -> UtcDateTime {
        self.stale_after
    }
}

/// State of one window of one account at one moment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuotaMeasurement {
    account_id: AccountId,
    window: QuotaWindow,
    reading: Known<Reading>,
    reset: Known<Reset>,
    source: SourceClass,
    validity: Validity,
}

/// How a measurement may be shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Freshness {
    /// Recent.
    Fresh,
    /// Old, but still from the current window.
    Stale,
    /// The window started again after this value; wait for a sync.
    Expired,
    /// There is no value.
    Unknown(UnknownReason),
}

impl QuotaMeasurement {
    /// Builds a measurement.
    ///
    /// # Errors
    /// Fails when the reading and the window use different units, or when the group of models has no name.
    pub fn new(
        account_id: AccountId,
        window: QuotaWindow,
        reading: Known<Reading>,
        reset: Known<Reset>,
        source: SourceClass,
        validity: Validity,
    ) -> Result<Self, DomainError> {
        if reading.known().is_some_and(|r| *r.unit() != window.unit) {
            return Err(DomainError::UnitMismatch);
        }
        // What cannot be read back must not be stored.
        Scope::parse(&window.scope.to_text())?;
        Unit::parse(&window.unit.to_text())?;
        Ok(Self {
            account_id,
            window,
            reading,
            reset,
            source,
            validity,
        })
    }

    /// Owner of the window.
    #[must_use]
    pub const fn account_id(&self) -> AccountId {
        self.account_id
    }

    /// The limit that was measured.
    #[must_use]
    pub const fn window(&self) -> &QuotaWindow {
        &self.window
    }

    /// Last reported value, even if old. Use [`Self::current`] for decisions.
    #[must_use]
    pub const fn last_reading(&self) -> &Known<Reading> {
        &self.reading
    }

    /// When the window starts again.
    #[must_use]
    pub const fn reset(&self) -> &Known<Reset> {
        &self.reset
    }

    /// Where the numbers come from.
    #[must_use]
    pub const fn source(&self) -> SourceClass {
        self.source
    }

    /// Period in which the value is recent.
    #[must_use]
    pub const fn validity(&self) -> Validity {
        self.validity
    }

    /// Time since the value was observed, never negative.
    #[must_use]
    pub fn age(&self, now: UtcDateTime) -> Duration {
        (now - self.validity.observed_at).max(Duration::ZERO)
    }

    /// How the value may be shown at `now`.
    #[must_use]
    pub fn freshness(&self, now: UtcDateTime) -> Freshness {
        if let Known::Unknown(reason) = self.reading {
            return Freshness::Unknown(reason);
        }
        if self.reset.known().is_some_and(|reset| reset.at <= now) {
            return Freshness::Expired;
        }
        let from_the_future = self.validity.observed_at > now.saturating_add(CLOCK_TOLERANCE);
        if now > self.validity.stale_after || from_the_future {
            return Freshness::Stale;
        }
        Freshness::Fresh
    }

    /// The value that still describes the window at `now`. A value from before a reset is not
    /// returned, and nothing is assumed in its place.
    #[must_use]
    pub fn current(&self, now: UtcDateTime) -> Option<&Reading> {
        match self.freshness(now) {
            Freshness::Fresh | Freshness::Stale => self.reading.known(),
            Freshness::Expired | Freshness::Unknown(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;
    use crate::{ResetPrecision, WindowKey, WindowKind};

    fn at(seconds: i64) -> UtcDateTime {
        UtcDateTime::from_unix_timestamp(seconds).unwrap()
    }

    #[allow(clippy::unnecessary_wraps)] // Every field of `Amounts` takes an option.
    fn amount(value: f64) -> Option<Amount> {
        Some(Amount::from_f64(value).unwrap())
    }

    fn percent_used(value: f64) -> Result<Reading, DomainError> {
        Reading::new(
            Unit::Percent,
            Amounts {
                used: amount(value),
                ..Amounts::default()
            },
        )
    }

    fn measure(reading: Known<Reading>, reset: Known<Reset>) -> QuotaMeasurement {
        let window = QuotaWindow {
            key: WindowKey::new("w").unwrap(),
            kind: WindowKind::Weekly,
            scope: Scope::Product,
            unit: Unit::Percent,
            pool: None,
        };
        let validity = Validity::new(at(1000), at(1600)).unwrap();
        let id = AccountId::new(uuid::Uuid::nil());
        QuotaMeasurement::new(id, window, reading, reset, SourceClass::Official, validity).unwrap()
    }

    fn exact(seconds: i64) -> Known<Reset> {
        Known::Known(Reset {
            at: at(seconds),
            precision: ResetPrecision::Exact,
        })
    }

    #[test]
    fn a_group_without_a_name_is_refused() {
        let good = measure(Known::Unknown(UnknownReason::NotReported), exact(5000));
        let mut window = good.window().clone();
        window.scope = Scope::ModelGroup(String::new());
        let unknown = Known::Unknown(UnknownReason::NotReported);
        let (id, validity) = (good.account_id(), good.validity());
        let result =
            QuotaMeasurement::new(id, window, unknown, exact(5000), good.source(), validity);
        assert!(result.is_err());
    }

    #[test]
    fn percent_out_of_range_is_rejected_not_clamped() {
        assert_eq!(percent_used(100.1), Err(DomainError::InvalidPercent));
        assert_eq!(percent_used(30.0).unwrap().percent_left(), amount(70.0));
    }

    #[test]
    fn percent_parts_must_agree() {
        let both = |used, remaining| {
            let amounts = Amounts {
                used: amount(used),
                limit: None,
                remaining: amount(remaining),
            };
            Reading::new(Unit::Percent, amounts)
        };
        assert!(both(30.4, 70.0).is_ok());
        assert_eq!(both(30.0, 50.0), Err(DomainError::InvalidPercent));
        let odd_limit = Amounts {
            used: amount(1.0),
            limit: amount(200.0),
            remaining: None,
        };
        assert_eq!(
            Reading::new(Unit::Percent, odd_limit),
            Err(DomainError::InvalidPercent)
        );
    }

    #[test]
    fn missing_limit_gives_no_percentage() {
        let amounts = Amounts {
            used: amount(0.0),
            ..Amounts::default()
        };
        let reading = Reading::new(Unit::Credits, amounts).unwrap();
        assert_eq!(reading.percent_left(), None);
        assert_eq!(reading.amounts().remaining, None);
        assert!(!reading.is_exhausted());
    }

    #[test]
    fn overspending_leaves_nothing() {
        let amounts = Amounts {
            used: amount(250.0),
            limit: amount(200.0),
            remaining: None,
        };
        let reading = Reading::new(Unit::Credits, amounts).unwrap();
        assert!(reading.is_exhausted());
        assert_eq!(reading.amounts().used, amount(250.0));
    }

    #[test]
    fn a_limit_alone_is_not_a_reading() {
        let amounts = Amounts {
            limit: amount(200.0),
            ..Amounts::default()
        };
        assert_eq!(
            Reading::new(Unit::Credits, amounts),
            Err(DomainError::EmptyReading)
        );
    }

    #[test]
    fn units_cannot_be_mixed() {
        let amounts = Amounts {
            used: amount(1.0),
            ..Amounts::default()
        };
        let credits = Reading::new(Unit::Credits, amounts).unwrap();
        let base = measure(Known::Unknown(UnknownReason::NeverSynced), exact(5000));
        let mixed = QuotaMeasurement::new(
            base.account_id,
            base.window,
            Known::Known(credits),
            base.reset,
            base.source,
            base.validity,
        );
        assert_eq!(mixed, Err(DomainError::UnitMismatch));
    }

    #[test]
    fn value_disappears_after_the_reset() {
        let m = measure(Known::Known(percent_used(90.0).unwrap()), exact(2000));
        assert_eq!(m.freshness(at(1600)), Freshness::Fresh);
        assert_eq!(m.freshness(at(1601)), Freshness::Stale);
        assert!(m.current(at(1999)).is_some());
        assert_eq!(m.freshness(at(2000)), Freshness::Expired);
        assert_eq!(m.current(at(2000)), None);
        assert!(m.last_reading().known().is_some());
    }

    #[test]
    fn clock_moved_back_gives_no_negative_age_and_no_false_freshness() {
        let m = measure(Known::Known(percent_used(1.0).unwrap()), exact(9_000_000));
        assert_eq!(m.age(at(0)), Duration::ZERO);
        assert_eq!(m.freshness(at(900)), Freshness::Fresh);
        assert_eq!(m.freshness(at(0)), Freshness::Stale);
    }

    proptest! {
        #[test]
        fn unknown_never_becomes_a_number(now in 0_i64..10_000, reset in 0_i64..10_000) {
            let m = measure(Known::Unknown(UnknownReason::ParseFailed), exact(reset));
            prop_assert_eq!(m.current(at(now)), None);
            prop_assert_eq!(m.freshness(at(now)), Freshness::Unknown(UnknownReason::ParseFailed));
        }

        #[test]
        fn percent_sides_add_up(used in 0_i64..=100_000_000) {
            let amounts = Amounts { used: Some(Amount::from_micros(used).unwrap()), ..Amounts::default() };
            let reading = Reading::new(Unit::Percent, amounts).unwrap();
            let left = reading.percent_left().unwrap();
            prop_assert_eq!(left.micros() + used, Amount::HUNDRED.micros());
        }
    }
}
