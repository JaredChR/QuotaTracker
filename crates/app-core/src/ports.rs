use std::future::Future;

use core_domain::{AccountId, Alias, ProviderId, QuotaMeasurement};
use time::UtcDateTime;

/// An account that the user added. It never holds a credential.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Account {
    /// Identifier.
    pub id: AccountId,
    /// Provider that owns the account.
    pub provider_id: ProviderId,
    /// Name chosen by the user, unique inside the provider.
    pub alias: Alias,
    /// Name of a colour token of the design system.
    pub color: String,
    /// Opaque reference to an entry of the operating system store.
    pub secret_ref: Option<String>,
    /// Hash that detects the same account added twice.
    pub identity_hash: Option<String>,
    /// Whether syncing is paused.
    pub paused: bool,
    /// When the account was added.
    pub created_at: UtcDateTime,
}

/// What the user may change in an account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountChanges {
    /// New name.
    pub alias: Alias,
    /// New colour token.
    pub color: String,
    /// New pause state.
    pub paused: bool,
}

/// Why a sync failed, without any provider output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SyncErrorKind {
    /// The user must sign in again.
    AuthExpired,
    /// The plan does not include this data.
    NotEntitled,
    /// The provider asked to wait.
    RateLimited,
    /// The official CLI is not installed.
    CliMissing,
    /// The official CLI is too old.
    CliOutdated,
    /// No answer before the deadline.
    Timeout,
    /// There is no connection.
    Offline,
    /// The answer has an unknown shape.
    UnexpectedFormat,
    /// The provider reported a failure.
    Upstream,
    /// A defect in this app.
    Internal,
}

impl SyncErrorKind {
    const ALL: [Self; 10] = [
        Self::AuthExpired,
        Self::NotEntitled,
        Self::RateLimited,
        Self::CliMissing,
        Self::CliOutdated,
        Self::Timeout,
        Self::Offline,
        Self::UnexpectedFormat,
        Self::Upstream,
        Self::Internal,
    ];

    /// Stable identifier for storage.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::AuthExpired => "auth_expired",
            Self::NotEntitled => "not_entitled",
            Self::RateLimited => "rate_limited",
            Self::CliMissing => "cli_missing",
            Self::CliOutdated => "cli_outdated",
            Self::Timeout => "timeout",
            Self::Offline => "offline",
            Self::UnexpectedFormat => "unexpected_format",
            Self::Upstream => "upstream",
            Self::Internal => "internal",
        }
    }

    /// Reads the stable identifier.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.as_str() == text)
    }
}

/// Result of the latest syncs of one account.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SyncStatus {
    /// Last time a sync ended, well or not.
    pub last_attempt_at: Option<UtcDateTime>,
    /// Last time a sync ended well.
    pub last_success_at: Option<UtcDateTime>,
    /// Failures since the last success.
    pub failure_count: u32,
    /// Cause of the last failure, cleared by a success.
    pub error: Option<SyncErrorKind>,
    /// When the next sync is planned.
    pub next_attempt_at: Option<UtcDateTime>,
}

/// Failure of a repository. It never carries stored values.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum StoreError {
    /// The account does not exist.
    #[error("not found")]
    NotFound,
    /// The alias or the account already exists in this provider.
    #[error("already exists")]
    Duplicate,
    /// A stored value breaks a domain rule.
    #[error("stored data is not valid")]
    InvalidData,
    /// The database could not complete the operation.
    #[error("storage is not available")]
    Unavailable,
}

/// Stores accounts.
pub trait AccountRepository {
    /// Adds an account.
    fn add_account(&self, account: &Account)
    -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Lists every account, oldest first.
    fn list_accounts(&self) -> impl Future<Output = Result<Vec<Account>, StoreError>> + Send;
    /// Changes an account.
    fn update_account(
        &self,
        id: AccountId,
        changes: &AccountChanges,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Deletes an account and everything recorded about it.
    fn delete_account(&self, id: AccountId) -> impl Future<Output = Result<(), StoreError>> + Send;
}

/// Stores measurements and the state of each sync.
pub trait QuotaRepository {
    /// Records a finished sync in one transaction. Windows that are missing from `measurements` are no
    /// longer listed, so an adapter must report an expected window without value as `Unknown`.
    fn record_success(
        &self,
        id: AccountId,
        measurements: &[QuotaMeasurement],
        at: UtcDateTime,
        next_attempt_at: Option<UtcDateTime>,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Records a failed sync. The last measurements stay as they are.
    fn record_failure(
        &self,
        id: AccountId,
        error: SyncErrorKind,
        at: UtcDateTime,
        next_attempt_at: Option<UtcDateTime>,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Latest measurement of every listed window of every account.
    fn latest_measurements(
        &self,
    ) -> impl Future<Output = Result<Vec<QuotaMeasurement>, StoreError>> + Send;
    /// Sync state of an account. An account that never synced has the default state.
    fn sync_status(
        &self,
        id: AccountId,
    ) -> impl Future<Output = Result<SyncStatus, StoreError>> + Send;
    /// Deletes detailed history observed before `cutoff`, except the latest value of each window.
    /// Returns the number of deleted rows.
    fn prune_history(
        &self,
        cutoff: UtcDateTime,
    ) -> impl Future<Output = Result<u64, StoreError>> + Send;
}

/// Stores preferences as text. Validation belongs to the use case that owns each key.
pub trait SettingsRepository {
    /// Reads a preference.
    fn setting(&self, key: &str)
    -> impl Future<Output = Result<Option<String>, StoreError>> + Send;
    /// Writes a preference.
    fn set_setting(
        &self,
        key: &str,
        value: &str,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_kinds_round_trip() {
        for kind in SyncErrorKind::ALL {
            assert_eq!(SyncErrorKind::parse(kind.as_str()), Some(kind));
        }
        assert_eq!(SyncErrorKind::parse("other"), None);
    }
}
