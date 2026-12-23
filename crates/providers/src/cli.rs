//! What the adapters of official CLIs share.

use std::{
    fs, io,
    path::{Path, PathBuf},
    thread::sleep,
    time::Duration,
};

use app_core::{ProfileStore, ProviderError, SyncErrorKind};
use cli_runner::{Program, RunError, UntrustedProgram};
use core_domain::AccountId;
use serde::de::DeserializeOwned;
use serde_json::Value;

pub(crate) type Find = dyn Fn() -> Result<Program, UntrustedProgram> + Send + Sync;

/// Time to sign in with the browser, with a second factor if there is one.
pub(crate) const SIGN_IN_TIME: Duration = Duration::from_secs(600);

/// Why signing in did not work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SignInError {
    /// The CLI could not do its part.
    #[error(transparent)]
    Provider(#[from] ProviderError),
    /// The CLI gave an address that is not a known sign-in page. It was not opened.
    #[error("the sign-in address is not known")]
    UnknownAddress,
    /// The browser could not be opened.
    #[error("the browser could not be opened")]
    Browser,
    /// The sign-in ended without an account.
    #[error("the sign-in was not completed")]
    NotCompleted,
    /// The CLI kept its credentials in a file. They were removed.
    #[error("the credentials were not protected")]
    PlainText,
}

impl From<SyncErrorKind> for SignInError {
    fn from(kind: SyncErrorKind) -> Self {
        Self::Provider(kind.into())
    }
}

/// The directory of a CLI inside the profile of an account.
pub(crate) fn home(
    profiles: &impl ProfileStore,
    id: AccountId,
    name: &str,
) -> Result<PathBuf, ProviderError> {
    let profile = profiles.create(id).map_err(|_| SyncErrorKind::Internal)?;
    let home = profile.join(name);
    match fs::symlink_metadata(&home) {
        Ok(meta) if meta.is_dir() && !meta.is_symlink() => {}
        Ok(_) => return Err(SyncErrorKind::Internal.into()),
        Err(_) => fs::create_dir(&home).map_err(internal)?,
    }
    Ok(home)
}

/// Deletes the directory of a CLI. Windows keeps the files of a program for a moment after it ends.
pub(crate) fn remove_home(home: &Path) -> Result<(), ProviderError> {
    for _ in 0..20 {
        match fs::remove_dir_all(home) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => {
                sleep(Duration::from_millis(100));
            }
            _ => return Ok(()),
        }
    }
    Err(SyncErrorKind::Internal.into())
}

#[allow(clippy::needless_pass_by_value)] // For `map_err`.
pub(crate) fn internal(_: io::Error) -> ProviderError {
    SyncErrorKind::Internal.into()
}

pub(crate) fn exists(path: &Path) -> Result<bool, ProviderError> {
    path.try_exists().map_err(internal)
}

pub(crate) fn remove_file(path: &Path) -> Result<(), ProviderError> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(internal(error)),
        _ => Ok(()),
    }
}

pub(crate) fn parse<T: DeserializeOwned>(value: Value) -> Result<T, ProviderError> {
    serde_json::from_value(value).map_err(|_| SyncErrorKind::UnexpectedFormat.into())
}

#[allow(clippy::needless_pass_by_value)] // For `map_err`.
pub(crate) fn run_error(error: RunError) -> ProviderError {
    match error {
        RunError::Start(_) => SyncErrorKind::CliMissing,
        RunError::Timeout => SyncErrorKind::Timeout,
        RunError::TooMuchOutput => SyncErrorKind::UnexpectedFormat,
        RunError::Closed => SyncErrorKind::Upstream,
    }
    .into()
}
