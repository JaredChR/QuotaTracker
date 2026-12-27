//! What the adapters of official CLIs share.

use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    thread::sleep,
    time::{Duration, SystemTime},
};

use app_core::{ProfileStore, ProviderError, SyncErrorKind};
use cli_runner::{Command, Limits, Program, RunError, Runner, UntrustedProgram};
use core_domain::AccountId;
use serde::de::DeserializeOwned;
use serde_json::Value;

pub(crate) type Find = dyn Fn() -> Result<Program, UntrustedProgram> + Send + Sync;

/// `--version` answers at once, or never when the version is too old.
const VERSION_TIME: Duration = Duration::from_secs(15);

/// Accounts of one provider that are read at once. Each one has its own profile, so they share no file.
pub(crate) const AT_ONCE: usize = 3;

type Version = (u32, u32, u32);

/// A program whose version is checked before its first use, because an older one could take the arguments for
/// something else.
pub(crate) struct Tool {
    find: Box<Find>,
    runner: Runner,
    oldest: Version,
    /// The executable whose version was accepted.
    accepted: Mutex<Option<(PathBuf, SystemTime)>>,
}

impl Tool {
    pub(crate) fn new(
        work_dir: PathBuf,
        oldest: Version,
        find: impl Fn() -> Result<Program, UntrustedProgram> + Send + Sync + 'static,
    ) -> Self {
        let limits = Limits {
            deadline: VERSION_TIME,
            ..Limits::default()
        };
        Self {
            find: Box::new(find),
            runner: Runner::new(work_dir, limits),
            oldest,
            accepted: Mutex::new(None),
        }
    }

    pub(crate) fn path(&self) -> Option<PathBuf> {
        (self.find)().ok().map(|program| program.path().to_owned())
    }

    /// The program, after its version was checked once for each change of the file.
    pub(crate) async fn program(&self) -> Result<Program, ProviderError> {
        let program = (self.find)().map_err(|_| SyncErrorKind::CliMissing)?;
        let changed = fs::metadata(program.path())
            .and_then(|meta| meta.modified())
            .map_err(|_| SyncErrorKind::CliMissing)?;
        let current = Some((program.path().to_owned(), changed));
        if *self.accepted.lock().unwrap_or_else(PoisonError::into_inner) == current {
            return Ok(program);
        }
        let command = Command {
            program: &program,
            args: &["--version"],
            env: &[],
        };
        let output = match self.runner.run(command).await {
            Err(RunError::Timeout) => return Err(SyncErrorKind::CliOutdated.into()),
            other => other.map_err(run_error)?,
        };
        if version(&output.stdout).is_none_or(|v| v < self.oldest) {
            return Err(SyncErrorKind::CliOutdated.into());
        }
        *self.accepted.lock().unwrap_or_else(PoisonError::into_inner) = current;
        Ok(program)
    }
}

/// The version at the start of a text. A name can follow it.
fn version(output: &[u8]) -> Option<Version> {
    let text = std::str::from_utf8(output)
        .ok()?
        .split_whitespace()
        .next()?;
    let mut parts = text.splitn(3, '.').map(|part| part.parse().ok());
    Some((parts.next()??, parts.next()??, parts.next()??))
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_as_numbers() {
        for (text, new_enough) in [
            ("1.6.1\n", true),
            ("1.6.1 (A name)\r\n", true),
            ("1.10.0", true),
            ("2.0.0", true),
            ("1.6.0", false),
            ("1.5.22", false),
            ("agy 1.6.1", false),
            ("", false),
        ] {
            let found = version(text.as_bytes()).is_some_and(|v| v >= (1, 6, 1));
            assert_eq!(found, new_enough, "{text}");
        }
    }
}
