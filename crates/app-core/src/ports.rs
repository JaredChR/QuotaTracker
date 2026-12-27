use std::{collections::HashMap, future::Future, io, path::PathBuf};

use core_domain::{AccountId, Alias, ProviderId, QuotaMeasurement, WindowKey};
use time::{Date, UtcDateTime};

use crate::{Alert, DailyUse, Sample, Secret, SecretRef, Subscription};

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
    /// Reference to an entry of the operating system store.
    pub secret_ref: Option<SecretRef>,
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
    /// Reads one account, including its current pause state.
    fn get_account(
        &self,
        id: AccountId,
    ) -> impl Future<Output = Result<Option<Account>, StoreError>> + Send;
    /// Changes an account.
    fn update_account(
        &self,
        id: AccountId,
        changes: &AccountChanges,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Records who an account belongs to. [`StoreError::Duplicate`] when another account of the provider
    /// already belongs to the same one.
    fn set_identity(
        &self,
        id: AccountId,
        hash: &str,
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
    /// All recorded sync states in one read. Accounts without an attempt are absent.
    fn sync_statuses(
        &self,
    ) -> impl Future<Output = Result<HashMap<AccountId, SyncStatus>, StoreError>> + Send;
    /// Deletes detailed history observed before `cutoff`, except the latest value of each window.
    /// Returns the number of deleted rows.
    fn prune_history(
        &self,
        cutoff: UtcDateTime,
    ) -> impl Future<Output = Result<u64, StoreError>> + Send;
}

/// Reads what was recorded about each limit.
pub trait HistoryRepository {
    /// Highest use of every limit in each day since `day`, oldest first. Days without values are missing.
    fn daily_use(
        &self,
        since: Date,
    ) -> impl Future<Output = Result<Vec<DailyUse>, StoreError>> + Send;
    /// Daily aggregates for one chart, from `since` inclusive to `until` exclusive.
    fn daily_range(
        &self,
        id: AccountId,
        window: &WindowKey,
        since: Date,
        until: Date,
    ) -> impl Future<Output = Result<Vec<DailyUse>, StoreError>> + Send;
    /// Values of one limit observed since a moment, oldest first. Unknown values are missing.
    fn samples(
        &self,
        id: AccountId,
        window: &WindowKey,
        since: UtcDateTime,
    ) -> impl Future<Output = Result<Vec<Sample>, StoreError>> + Send;
}

/// Stores what the user tells about the plan of each account.
pub trait PlanRepository {
    /// Every subscription that the user described.
    fn subscriptions(
        &self,
    ) -> impl Future<Output = Result<Vec<(AccountId, Subscription)>, StoreError>> + Send;
    /// Replaces the subscription of an account, or removes it.
    fn set_subscription(
        &self,
        id: AccountId,
        subscription: Option<&Subscription>,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
}

/// Stores what was told to the user.
pub trait AlertRepository {
    /// Records new alerts. One that is already recorded for the same period is ignored.
    fn record_alerts(
        &self,
        alerts: &[Alert],
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Alerts raised since a moment, newest first.
    fn alerts_since(
        &self,
        since: UtcDateTime,
    ) -> impl Future<Output = Result<Vec<Alert>, StoreError>> + Send;
    /// Marks as seen every alert raised until a moment.
    fn dismiss_alerts(
        &self,
        until: UtcDateTime,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Marks as read the alert with a key, or without one every alert raised until a moment. They stay listed.
    fn read_alerts(
        &self,
        key: Option<&str>,
        until: UtcDateTime,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
    /// Deletes the alerts raised before `cutoff`.
    fn prune_alerts(
        &self,
        cutoff: UtcDateTime,
    ) -> impl Future<Output = Result<(), StoreError>> + Send;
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

/// Failure of the operating system credential store. It never carries the credential.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the credential store failed with code {0}")]
pub struct SecretStoreError(pub u32);

/// Keeps credentials in the operating system store.
pub trait SecretStore {
    /// Writes a credential, replacing the previous one.
    ///
    /// # Errors
    /// Fails when the store refuses the operation.
    fn write(&self, reference: SecretRef, secret: &Secret) -> Result<(), SecretStoreError>;
    /// Reads a credential. `None` when there is no such entry.
    ///
    /// # Errors
    /// Fails when the store refuses the operation.
    fn read(&self, reference: SecretRef) -> Result<Option<Secret>, SecretStoreError>;
    /// Deletes a credential. Deleting a missing entry is not an error.
    ///
    /// # Errors
    /// Fails when the store refuses the operation.
    fn delete(&self, reference: SecretRef) -> Result<(), SecretStoreError>;
    /// Lists every entry that this store wrote.
    ///
    /// # Errors
    /// Fails when the store refuses the operation.
    fn list(&self) -> Result<Vec<SecretRef>, SecretStoreError>;
}

/// Failure of a profile directory operation.
#[derive(Debug, thiserror::Error)]
pub enum ProfileError {
    /// The path is a link or leaves the data directory. Nothing was deleted.
    #[error("the profile directory is not safe to use")]
    Unsafe,
    /// A file operation failed.
    #[error("file error: {}", .0.kind())]
    Io(#[from] io::Error),
}

/// Private directory of each account, used by official CLIs for their own session.
pub trait ProfileStore {
    /// Creates the directory if needed and returns its path.
    ///
    /// # Errors
    /// Fails when the path is not safe or cannot be created.
    fn create(&self, id: AccountId) -> Result<PathBuf, ProfileError>;
    /// Deletes the directory. A missing directory is not an error.
    ///
    /// # Errors
    /// Fails when the path is not safe or something cannot be deleted.
    fn remove(&self, id: AccountId) -> Result<(), ProfileError>;
}

/// The provider session could not be closed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the provider session could not be closed")]
pub struct RevokeError;

/// Closes sessions through the official mechanism of each provider.
pub trait ProviderSessions {
    /// Stops the running sync of the account and closes its session. Accounts without a session succeed.
    fn revoke(&self, account: &Account) -> impl Future<Output = Result<(), RevokeError>> + Send;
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
