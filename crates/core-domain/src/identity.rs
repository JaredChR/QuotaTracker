use std::fmt;

use uuid::Uuid;

use crate::DomainError;

/// Identifier of an account, random and unrelated to the provider's own identifier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct AccountId(Uuid);

impl AccountId {
    /// Wraps a UUID.
    #[must_use]
    pub const fn new(id: Uuid) -> Self {
        Self(id)
    }

    /// Reads the text form.
    ///
    /// # Errors
    /// Fails when the text is not a hyphenated lowercase UUID.
    pub fn parse(text: &str) -> Result<Self, DomainError> {
        Uuid::try_parse(text)
            .ok()
            .map(Self)
            .filter(|id| id.to_string() == text)
            .ok_or(DomainError::InvalidText("account id"))
    }
}

impl fmt::Display for AccountId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

fn is_slug(text: &str, extra: &[char]) -> bool {
    text.chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || extra.contains(&c))
}

macro_rules! text_type {
    ($(#[$doc:meta])* $name:ident, $label:literal, $max:literal, $valid:expr) => {
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub struct $name(String);

        impl $name {
            /// Validates the text.
            ///
            /// # Errors
            /// Fails when the text is empty, too long or has forbidden characters.
            pub fn new(text: impl Into<String>) -> Result<Self, DomainError> {
                let text = text.into();
                let valid: fn(&str) -> bool = $valid;
                if text.is_empty() || text.chars().count() > $max || !valid(&text) {
                    return Err(DomainError::InvalidText($label));
                }
                Ok(Self(text))
            }

            /// The validated text.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

text_type!(
    /// Stable identifier of a provider, such as `opencode-go`.
    ProviderId,
    "provider id",
    40,
    |t| is_slug(t, &['-'])
);
text_type!(
    /// Stable identifier of a window inside an account, such as `codex/300`.
    WindowKey,
    "window key",
    120,
    |t| is_slug(t, &['-', '_', '.', '/'])
);
text_type!(
    /// Identifier of a limit shared by several products.
    PoolId,
    "pool id",
    120,
    |t| is_slug(t, &['-', '_', '.', '/'])
);
text_type!(
    /// Name that the user gives to an account.
    Alias,
    "alias",
    60,
    |t| t.trim() == t && !t.chars().any(char::is_control)
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_validated() {
        assert!(Alias::new("Trabajo ñ 😀").is_ok());
        for bad in ["", " x", "x ", "a\nb", "a\0"] {
            assert!(Alias::new(bad).is_err(), "{bad:?}");
        }
        assert!(Alias::new("ñ".repeat(60)).is_ok());
        assert!(Alias::new("ñ".repeat(61)).is_err());
        assert!(ProviderId::new("opencode-go").is_ok());
        assert!(ProviderId::new("../codex").is_err());
        assert!(WindowKey::new("codex/300").is_ok());
        assert!(WindowKey::new("Codex 300").is_err());
    }

    #[test]
    fn account_ids_have_one_text_form() {
        let text = "0f8fad5b-d9cb-469f-a165-70867728950e";
        assert_eq!(AccountId::parse(text).unwrap().to_string(), text);
        assert!(AccountId::parse(&text.to_uppercase()).is_err());
        assert!(AccountId::parse("..").is_err());
    }
}
