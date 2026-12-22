/// A value that may be missing. It has no default and no conversion to a number on purpose:
/// an unknown quota must never turn into 0% or 100%.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Known<T> {
    /// The value was reported.
    Known(T),
    /// The value is missing, with the cause.
    Unknown(UnknownReason),
}

impl<T> Known<T> {
    /// The value, if there is one.
    pub const fn known(&self) -> Option<&T> {
        match self {
            Self::Known(value) => Some(value),
            Self::Unknown(_) => None,
        }
    }

    /// Why the value is missing, if it is.
    pub const fn unknown_reason(&self) -> Option<UnknownReason> {
        match self {
            Self::Known(_) => None,
            Self::Unknown(reason) => Some(*reason),
        }
    }
}

/// Why a value is missing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UnknownReason {
    /// The provider answered without this value.
    NotReported,
    /// The provider has no such value.
    NotSupported,
    /// No sync has finished yet.
    NeverSynced,
    /// The answer could not be understood.
    ParseFailed,
    /// The window starts with the first use.
    WindowNotStarted,
}

impl UnknownReason {
    const ALL: [(Self, &'static str); 5] = [
        (Self::NotReported, "not_reported"),
        (Self::NotSupported, "not_supported"),
        (Self::NeverSynced, "never_synced"),
        (Self::ParseFailed, "parse_failed"),
        (Self::WindowNotStarted, "window_not_started"),
    ];

    /// Stable identifier for storage.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::NotReported => "not_reported",
            Self::NotSupported => "not_supported",
            Self::NeverSynced => "never_synced",
            Self::ParseFailed => "parse_failed",
            Self::WindowNotStarted => "window_not_started",
        }
    }

    /// Reads the stable identifier.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|(_, name)| *name == text)
            .map(|(reason, _)| reason)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reasons_round_trip() {
        for (reason, name) in UnknownReason::ALL {
            assert_eq!(reason.as_str(), name);
            assert_eq!(UnknownReason::parse(name), Some(reason));
        }
        assert_eq!(UnknownReason::parse("0"), None);
    }
}
