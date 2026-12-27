use std::fmt;

use sha2::{Digest, Sha256};

/// Who an account belongs to at its provider, such as a user identifier. It is personal data: it is never
/// stored or printed, only its salted hash.
pub struct Identity(String);

impl Identity {
    /// Wraps what the provider reported.
    #[must_use]
    pub fn new(text: String) -> Self {
        Self(text)
    }

    /// A hash that is equal only for the same identity, provider and computer.
    #[must_use]
    pub fn hash(&self, salt: &str, provider: &str) -> String {
        use fmt::Write;
        // The separator cannot be inside a salt or a provider, so different parts never look the same.
        let digest = Sha256::digest(format!("{salt}\n{provider}\n{}", self.0));
        digest.iter().fold(String::new(), |mut text, byte| {
            // Writing to a string cannot fail.
            let _ = write!(text, "{byte:02x}");
            text
        })
    }
}

impl fmt::Debug for Identity {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Identity(..)")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hash_depends_on_every_part_and_hides_the_identity() {
        let hash = |who: &str, salt, provider| Identity::new(who.into()).hash(salt, provider);
        let base = hash("someone@example.com", "a", "x");
        assert_eq!(base, hash("someone@example.com", "a", "x"));
        assert_eq!(base.len(), 64);
        for other in [
            hash("other@example.com", "a", "x"),
            hash("someone@example.com", "b", "x"),
            hash("someone@example.com", "a", "y"),
        ] {
            assert_ne!(base, other);
        }
        assert!(!format!("{:?}", Identity::new("someone".into())).contains("someone"));
    }
}
