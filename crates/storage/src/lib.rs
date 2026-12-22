//! SQLite persistence. Credentials are never stored here.

mod accounts;
mod alerts;
mod database;
mod history;
mod plans;
mod profiles;
mod quotas;
mod settings;

pub use database::{Database, OpenError, list_backups, restore_backup};
pub use profiles::ProfileDirectories;

use app_core::StoreError;
use core_domain::DomainError;
use time::UtcDateTime;

fn store_error(error: &sqlx::Error) -> StoreError {
    match error.as_database_error() {
        Some(e) if e.is_unique_violation() => StoreError::Duplicate,
        Some(e) if e.is_foreign_key_violation() => StoreError::NotFound,
        _ => StoreError::Unavailable,
    }
}

fn domain_error(_: DomainError) -> StoreError {
    StoreError::InvalidData
}

fn instant(seconds: i64) -> Result<UtcDateTime, StoreError> {
    UtcDateTime::from_unix_timestamp(seconds).map_err(|_| StoreError::InvalidData)
}
