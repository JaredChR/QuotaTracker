use std::fmt;

use uuid::Uuid;
use zeroize::Zeroizing;

/// Largest secret that Windows Credential Manager accepts, in bytes.
const MAX_BYTES: usize = 2560;

/// A credential. The memory is cleared on drop.
///
/// It cannot be printed, copied or serialised, so it cannot reach a log or the webview by accident:
///
/// ```compile_fail,E0277
/// let secret = app_core::Secret::new("example").unwrap();
/// println!("{secret:?}");
/// ```
/// ```compile_fail,E0277
/// let secret = app_core::Secret::new("example").unwrap();
/// println!("{secret}");
/// ```
/// ```compile_fail,E0599
/// let secret = app_core::Secret::new("example").unwrap();
/// let copy = secret.clone();
/// ```
pub struct Secret(Zeroizing<String>);

/// The text cannot be a credential. The text itself is not included.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum InvalidSecret {
    /// Nothing was entered.
    #[error("the credential is empty")]
    Empty,
    /// It does not fit in the operating system store.
    #[error("the credential is too long")]
    TooLong,
    /// It has spaces or control characters inside.
    #[error("the credential has characters that are not valid")]
    InvalidCharacters,
}

impl Secret {
    /// Validates a credential. Spaces around it, common after pasting, are removed.
    ///
    /// # Errors
    /// Fails when it is empty, too long or has spaces or control characters inside.
    pub fn new(text: &str) -> Result<Self, InvalidSecret> {
        let text = text.trim();
        if text.is_empty() {
            return Err(InvalidSecret::Empty);
        }
        if text.len() > MAX_BYTES {
            return Err(InvalidSecret::TooLong);
        }
        if text.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err(InvalidSecret::InvalidCharacters);
        }
        Ok(Self(Zeroizing::new(text.to_owned())))
    }

    /// The credential itself. Call it only where the value leaves for the store or the provider.
    #[must_use]
    pub fn expose(&self) -> &str {
        &self.0
    }
}

/// Random reference to a stored credential. It reveals nothing about it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct SecretRef(Uuid);

impl SecretRef {
    /// Creates a new reference.
    #[must_use]
    pub fn random() -> Self {
        Self(Uuid::new_v4())
    }

    /// Reads the text form.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        Uuid::try_parse(text)
            .ok()
            .map(Self)
            .filter(|r| r.to_string() == text)
    }
}

impl fmt::Display for SecretRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_is_validated() {
        assert_eq!(Secret::new("  key-1\r\n").ok().unwrap().expose(), "key-1");
        assert_eq!(Secret::new(" \t ").err(), Some(InvalidSecret::Empty));
        assert_eq!(
            Secret::new("a b").err(),
            Some(InvalidSecret::InvalidCharacters)
        );
        assert_eq!(
            Secret::new("a\0b").err(),
            Some(InvalidSecret::InvalidCharacters)
        );
        assert!(Secret::new(&"k".repeat(MAX_BYTES)).is_ok());
        assert_eq!(
            Secret::new(&"k".repeat(MAX_BYTES + 1)).err(),
            Some(InvalidSecret::TooLong)
        );
    }

    #[test]
    fn references_round_trip() {
        let reference = SecretRef::random();
        assert_eq!(SecretRef::parse(&reference.to_string()), Some(reference));
        assert_eq!(SecretRef::parse("*"), None);
    }
}
