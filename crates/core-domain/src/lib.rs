//! Domain types and rules. No I/O, no async and no clock access: callers pass the current time.

mod amount;
mod availability;
mod identity;
mod known;
mod measurement;
mod reset;
mod window;

pub use amount::Amount;
pub use availability::{Availability, Summary, count_shared_once, rank, summarize};
pub use identity::{AccountId, Alias, PoolId, ProviderId, WindowKey};
pub use known::{Known, UnknownReason};
pub use measurement::{Amounts, Freshness, QuotaMeasurement, Reading, SourceClass, Validity};
pub use reset::{Reset, ResetPrecision, next_month_start};
pub use window::{QuotaWindow, Scope, Unit, WindowKind};

/// A value that breaks a domain rule. It never carries the rejected value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum DomainError {
    /// Text is empty, too long or has forbidden characters.
    #[error("invalid {0}")]
    InvalidText(&'static str),
    /// A number is negative, not finite or too large.
    #[error("amount is out of range")]
    AmountOutOfRange,
    /// A percentage is outside 0-100 or its parts do not add up.
    #[error("percentage is not valid")]
    InvalidPercent,
    /// A reading was built without any number.
    #[error("reading has no amounts")]
    EmptyReading,
    /// The reading uses a unit other than the one of its window.
    #[error("reading and window use different units")]
    UnitMismatch,
    /// A reading expires before it was observed.
    #[error("validity ends before it starts")]
    InvalidValidity,
}
