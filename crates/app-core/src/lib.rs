//! Use cases, sync engine and the ports that infrastructure implements.

mod accounts;
mod alerts;
mod identity;
mod manual;
mod ports;
mod schedule;
mod secret;
mod sync;

pub use accounts::{
    AccountError, AccountService, DeletionError, DeletionReport, DeletionStep, NewAccount,
    Revocation,
};
pub use alerts::{Alert, AlertKind, AlertRules, QuietHours, THRESHOLDS, find_alerts, is_current};
pub use identity::Identity;
pub use manual::{InvalidManual, ManualEntry, ManualWindow, manual_measurements};
pub use ports::{
    Account, AccountChanges, AccountRepository, AlertRepository, ProfileError, ProfileStore,
    ProviderSessions, QuotaRepository, RevokeError, SecretStore, SecretStoreError,
    SettingsRepository, StoreError, SyncErrorKind, SyncStatus,
};
pub use schedule::{Transport, is_due, next_after_failure, next_after_success};
pub use secret::{InvalidSecret, Secret, SecretRef};
pub use sync::{
    Adapters, BoxFuture, Clock, ProviderAdapter, ProviderError, Refusal, SyncEngine, SyncOutcome,
    SystemClock, Trigger,
};
