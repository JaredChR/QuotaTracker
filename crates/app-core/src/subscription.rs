use time::Date;

/// Longest name of a plan.
const PLAN_LENGTH: usize = 60;
/// More than any subscription costs in any currency.
const MAX_PRICE: i64 = 100_000_000_000;

/// How the user got the plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanKind {
    /// The user pays for it.
    Paid,
    /// It costs nothing.
    Free,
    /// It costs nothing or less while the user studies.
    Student,
}

/// How often the price is paid.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Billing {
    /// Each month.
    Monthly,
    /// Each year.
    Yearly,
}

/// An amount of money in the smallest unit of its currency.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Price {
    /// For example cents.
    pub minor: i64,
    /// ISO 4217 code.
    pub currency: String,
}

/// What the user typed about a plan. No provider reports it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Subscription {
    /// Name of the plan.
    pub plan: Option<String>,
    /// How the user got it.
    pub kind: PlanKind,
    /// What it costs each time, if the user told it.
    pub price: Option<Price>,
    /// How often it is paid.
    pub billing: Billing,
    /// A day on which it renews. The next ones follow from it.
    pub renews_on: Option<Date>,
}

impl Subscription {
    /// Whether the texts and the price can be stored.
    #[must_use]
    pub fn is_valid(&self) -> bool {
        let plan = self.plan.as_deref().is_none_or(|plan| {
            !plan.trim().is_empty()
                && plan.chars().count() <= PLAN_LENGTH
                && !plan.chars().any(char::is_control)
        });
        let price = self.price.as_ref().is_none_or(|price| {
            (0..=MAX_PRICE).contains(&price.minor)
                && price.currency.len() == 3
                && price.currency.bytes().all(|b| b.is_ascii_uppercase())
        });
        plan && price
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wrong_texts_and_prices_are_refused() {
        let valid = |plan: Option<&str>, minor, currency: &str| {
            Subscription {
                plan: plan.map(Into::into),
                kind: PlanKind::Paid,
                price: Some(Price {
                    minor,
                    currency: currency.into(),
                }),
                billing: Billing::Monthly,
                renews_on: None,
            }
            .is_valid()
        };
        assert!(valid(Some("Plus"), 2000, "USD") && valid(None, 0, "JPY"));
        assert!(!valid(Some(" "), 1, "USD") && !valid(Some("a\nb"), 1, "USD"));
        assert!(!valid(Some(&"x".repeat(61)), 1, "USD"));
        assert!(!valid(None, -1, "USD") && !valid(None, MAX_PRICE + 1, "USD"));
        assert!(!valid(None, 1, "usd") && !valid(None, 1, "US") && !valid(None, 1, "é1"));
    }
}
