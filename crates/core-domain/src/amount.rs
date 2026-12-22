use crate::DomainError;

const MICROS_PER_UNIT: i64 = 1_000_000;

/// Non-negative quantity in millionths, so that no floating-point drift accumulates.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Amount(i64);

impl Amount {
    /// Nothing at all.
    pub const ZERO: Self = Self(0);
    /// One hundred, the limit of every percentage.
    pub const HUNDRED: Self = Self(100 * MICROS_PER_UNIT);

    /// Builds an amount from millionths.
    ///
    /// # Errors
    /// Fails when the value is negative.
    pub const fn from_micros(micros: i64) -> Result<Self, DomainError> {
        if micros < 0 {
            return Err(DomainError::AmountOutOfRange);
        }
        Ok(Self(micros))
    }

    /// Builds an amount from a number reported by a provider, rounded to millionths.
    ///
    /// # Errors
    /// Fails when the value is negative, not finite or too large to be exact.
    pub fn from_f64(value: f64) -> Result<Self, DomainError> {
        // Above 2^53 millionths an f64 no longer holds every integer.
        const MAX_EXACT: f64 = 9_007_199_254_740_992.0;
        let micros = (value * 1_000_000.0).round();
        if !(0.0..=MAX_EXACT).contains(&micros) || value < 0.0 {
            return Err(DomainError::AmountOutOfRange);
        }
        #[allow(clippy::cast_possible_truncation)] // The range was checked above.
        Ok(Self(micros as i64))
    }

    /// The value in millionths.
    #[must_use]
    pub const fn micros(self) -> i64 {
        self.0
    }

    /// Subtracts without going below zero.
    #[must_use]
    pub const fn saturating_sub(self, other: Self) -> Self {
        if other.0 >= self.0 {
            return Self::ZERO;
        }
        Self(self.0 - other.0)
    }

    /// This amount as a percentage of `limit`, rounded down and capped at 100.
    /// `None` when the limit is zero.
    #[must_use]
    pub fn percent_of(self, limit: Self) -> Option<Self> {
        let percent =
            (i128::from(self.0) * i128::from(Self::HUNDRED.0)).checked_div(limit.0.into())?;
        Some(i64::try_from(percent).map_or(Self::HUNDRED, |p| Self(p.min(Self::HUNDRED.0))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn rejects_numbers_that_are_not_quantities() {
        for value in [-0.1, -1e-9, f64::NAN, f64::INFINITY, 1e300] {
            assert_eq!(
                Amount::from_f64(value),
                Err(DomainError::AmountOutOfRange),
                "{value}"
            );
        }
        assert!(Amount::from_micros(-1).is_err());
    }

    #[test]
    fn percent_of_zero_limit_is_not_a_number() {
        assert_eq!(Amount::ZERO.percent_of(Amount::ZERO), None);
    }

    #[test]
    fn a_sliver_left_is_not_reported_as_nothing_or_everything() {
        let limit = Amount(3);
        assert_eq!(Amount(1).percent_of(limit), Some(Amount(33_333_333)));
        assert!(Amount(2).percent_of(limit) < Some(Amount::HUNDRED));
    }

    proptest! {
        #[test]
        fn percent_stays_in_range(part in 0..=i64::MAX, limit in 1..=i64::MAX) {
            let percent = Amount(part).percent_of(Amount(limit)).unwrap();
            prop_assert!(percent <= Amount::HUNDRED);
        }

        #[test]
        fn whole_numbers_are_exact(value in 0_u32..) {
            prop_assert_eq!(Amount::from_f64(f64::from(value)).unwrap().micros(), i64::from(value) * 1_000_000);
        }
    }
}
