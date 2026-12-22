use crate::{DomainError, PoolId, WindowKey};

/// One limit of an account: what it counts and how often it starts again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuotaWindow {
    /// Stable key inside the account.
    pub key: WindowKey,
    /// Duration of the window.
    pub kind: WindowKind,
    /// What the limit applies to.
    pub scope: Scope,
    /// What the limit counts.
    pub unit: Unit,
    /// Set when several products or accounts spend the same limit.
    pub pool: Option<PoolId>,
}

/// Duration of a window.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WindowKind {
    /// Starts with use and lasts a number of minutes.
    Rolling {
        /// Length of the window.
        minutes: u32,
    },
    /// Seven days.
    Weekly,
    /// One calendar or billing month.
    Monthly,
    /// Anything else the provider reports.
    Other,
}

/// What a limit applies to.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Scope {
    /// Every use of the product.
    Product,
    /// Only some models, such as "Gemini models".
    ModelGroup(String),
}

impl Scope {
    /// Text form for storage.
    #[must_use]
    pub fn to_text(&self) -> String {
        match self {
            Self::Product => "product".into(),
            Self::ModelGroup(name) => format!("models:{name}"),
        }
    }

    /// Reads the text form.
    ///
    /// # Errors
    /// Fails when the text has another form.
    pub fn parse(text: &str) -> Result<Self, DomainError> {
        match text.split_once(':') {
            None if text == "product" => Ok(Self::Product),
            Some(("models", name)) if !name.is_empty() => Ok(Self::ModelGroup(name.into())),
            _ => Err(DomainError::InvalidText("scope")),
        }
    }
}

/// What a limit counts. Different units are never added or compared.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Unit {
    /// Share of a limit whose size is not published.
    Percent,
    /// Model tokens.
    Tokens,
    /// Requests.
    Requests,
    /// Provider credits.
    Credits,
    /// Chat messages.
    Messages,
    /// A unit without a dedicated variant.
    Custom(String),
}

impl Unit {
    /// Text form for storage.
    #[must_use]
    pub fn to_text(&self) -> String {
        match self {
            Self::Percent => "percent".into(),
            Self::Tokens => "tokens".into(),
            Self::Requests => "requests".into(),
            Self::Credits => "credits".into(),
            Self::Messages => "messages".into(),
            Self::Custom(name) => format!("custom:{name}"),
        }
    }

    /// Reads the text form.
    ///
    /// # Errors
    /// Fails when the text has another form.
    pub fn parse(text: &str) -> Result<Self, DomainError> {
        Ok(match text {
            "percent" => Self::Percent,
            "tokens" => Self::Tokens,
            "requests" => Self::Requests,
            "credits" => Self::Credits,
            "messages" => Self::Messages,
            _ => match text.split_once(':') {
                Some(("custom", name)) if !name.is_empty() => Self::Custom(name.into()),
                _ => return Err(DomainError::InvalidText("unit")),
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_forms_round_trip() {
        for unit in [
            Unit::Percent,
            Unit::Tokens,
            Unit::Requests,
            Unit::Credits,
            Unit::Messages,
            Unit::Custom("a:b".into()),
        ] {
            assert_eq!(Unit::parse(&unit.to_text()), Ok(unit));
        }
        for scope in [Scope::Product, Scope::ModelGroup("Claude: GPT".into())] {
            assert_eq!(Scope::parse(&scope.to_text()), Ok(scope));
        }
        assert!(Unit::parse("custom:").is_err());
        assert!(Scope::parse("models:").is_err());
    }
}
