//! Use cases, sync engine and the ports that infrastructure implements.

mod accounts;
mod advisor;
mod alerts;
mod history;
mod identity;
mod manual;
mod ports;
mod schedule;
mod secret;
mod subscription;
mod sync;

pub use accounts::{
    AccountError, AccountService, DeletionError, DeletionReport, DeletionStep, NewAccount,
    Revocation,
};
pub use advisor::{AccountRule, Advice, Candidate, Reason, Skipped, advise};
pub use alerts::{Alert, AlertKind, AlertRules, QuietHours, THRESHOLDS, find_alerts, is_current};
pub use history::{DailyUse, Projection, Sample, parse_day, project, use_by_day, use_by_hour};
pub use identity::Identity;
pub use manual::{InvalidManual, ManualEntry, ManualWindow, manual_measurements};
pub use ports::{
    Account, AccountChanges, AccountRepository, AlertRepository, HistoryRepository, PlanRepository,
    ProfileError, ProfileStore, ProviderSessions, QuotaRepository, RevokeError, SecretStore,
    SecretStoreError, SettingsRepository, StoreError, SyncErrorKind, SyncStatus,
};
pub use schedule::{Transport, is_due, next_after_failure, next_after_success};
pub use secret::{InvalidSecret, Secret, SecretRef};
pub use subscription::{Billing, PlanKind, Price, Subscription};
pub use sync::{
    Adapters, BoxFuture, Clock, ProviderAdapter, ProviderError, Refusal, SyncEngine, SyncOutcome,
    SystemClock, Trigger,
};
