//! `Antigravity` through `agy usage --json`. The command is documented at
//! <https://antigravity.google/docs/cli/commands/usage/>, read on 2026-12-21. The shape of its answer is not: it
//! was seen with 1.6.1.
//!
//! It uses the session that the user already has in `agy`. This app never signs in or out.

use std::{
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
    time::SystemTime,
};

use app_core::{
    Account, BoxFuture, Clock, ProviderAdapter, ProviderError, SyncErrorKind, Transport,
};
use cli_runner::{Command, Limits, Output, Program, RunError, Runner, UntrustedProgram};
use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind,
};
use serde::Deserialize;
use time::{Duration, OffsetDateTime, UtcDateTime, format_description::well_known::Rfc3339};

use crate::cli::{Find, run_error};

/// Identifier of `Antigravity`.
pub const ANTIGRAVITY: &str = "google-antigravity";
/// The oldest version that was tested. 1.5.7 does not have the command and hangs.
const OLDEST: (u32, u32, u32) = (1, 6, 1);
/// `--version` answers at once, or never when the version is too old.
const VERSION_TIME: std::time::Duration = std::time::Duration::from_secs(15);
/// Three times the default interval, so that one failed sync does not mark the value as old.
const STALE_AFTER: Duration = Duration::minutes(45);

/// Adapter of `Antigravity`. There is one account, the one of `agy` on this computer.
pub struct Antigravity {
    id: ProviderId,
    find: Box<Find>,
    runner: Runner,
    version_runner: Runner,
    clock: Arc<dyn Clock>,
    /// The executable whose version was accepted.
    accepted: Mutex<Option<(PathBuf, SystemTime)>>,
}

#[derive(Deserialize)]
struct Answer {
    status: String,
    command: Answered,
}

#[derive(Deserialize)]
struct Answered {
    name: String,
    data: Data,
}

#[derive(Deserialize)]
struct Data {
    groups: Vec<Group>,
}

#[derive(Deserialize)]
struct Group {
    name: String,
    buckets: Vec<Bucket>,
}

#[derive(Deserialize)]
struct Bucket {
    id: String,
    window: Option<String>,
    remaining_fraction: Option<f64>,
    reset_time: Option<String>,
}

impl Antigravity {
    /// Creates the adapter. `work_dir` is an empty directory of this app.
    ///
    /// # Errors
    /// Fails only if a constant of this module is wrong.
    pub fn new(work_dir: PathBuf, clock: Arc<dyn Clock>) -> Result<Self, ProviderError> {
        Self::with_program(work_dir, clock, installed)
    }

    /// Creates the adapter with another way to find the program. For tests.
    ///
    /// # Errors
    /// Fails only if a constant of this module is wrong.
    pub fn with_program(
        work_dir: PathBuf,
        clock: Arc<dyn Clock>,
        find: impl Fn() -> Result<Program, UntrustedProgram> + Send + Sync + 'static,
    ) -> Result<Self, ProviderError> {
        Ok(Self {
            id: ProviderId::new(ANTIGRAVITY).map_err(|_| SyncErrorKind::Internal)?,
            find: Box::new(find),
            runner: Runner::new(work_dir.clone(), Limits::default()),
            version_runner: Runner::new(
                work_dir,
                Limits {
                    deadline: VERSION_TIME,
                    ..Limits::default()
                },
            ),
            clock,
            accepted: Mutex::new(None),
        })
    }

    /// The program that this module runs, to show it to the user.
    #[must_use]
    pub fn tool(&self) -> Option<PathBuf> {
        (self.find)().ok().map(|program| program.path().to_owned())
    }

    /// Whether the CLI is installed and has the command.
    ///
    /// # Errors
    /// Fails with [`SyncErrorKind::CliMissing`] or [`SyncErrorKind::CliOutdated`].
    pub async fn check_installed(&self) -> Result<(), ProviderError> {
        self.program().await.map(drop)
    }

    /// The program, after its version was checked once for each change of the file. An older version could
    /// take `usage` for something else.
    async fn program(&self) -> Result<Program, ProviderError> {
        let program = (self.find)().map_err(|_| SyncErrorKind::CliMissing)?;
        let changed = fs::metadata(program.path())
            .and_then(|meta| meta.modified())
            .map_err(|_| SyncErrorKind::CliMissing)?;
        let current = Some((program.path().to_owned(), changed));
        if *self.accepted.lock().unwrap_or_else(PoisonError::into_inner) == current {
            return Ok(program);
        }
        let output = match run(&self.version_runner, &program, &["--version"]).await {
            Err(RunError::Timeout) => return Err(SyncErrorKind::CliOutdated.into()),
            other => other.map_err(run_error)?,
        };
        if version(&output.stdout).is_none_or(|v| v < OLDEST) {
            return Err(SyncErrorKind::CliOutdated.into());
        }
        *self.accepted.lock().unwrap_or_else(PoisonError::into_inner) = current;
        Ok(program)
    }

    async fn read(&self, account: AccountId) -> Result<Vec<QuotaMeasurement>, ProviderError> {
        let program = self.program().await?;
        let output = run(&self.runner, &program, &["usage", "--json"])
            .await
            .map_err(run_error)?;
        if output.code != Some(0) {
            return Err(failure(&output.stderr).into());
        }
        measurements(&output.stdout, account, self.clock.now())
    }
}

impl ProviderAdapter for Antigravity {
    fn provider_id(&self) -> &ProviderId {
        &self.id
    }

    fn transport(&self) -> Transport {
        Transport::Cli
    }

    fn fetch<'a>(
        &'a self,
        account: &'a Account,
    ) -> BoxFuture<'a, Result<Vec<QuotaMeasurement>, ProviderError>> {
        Box::pin(self.read(account.id))
    }

    /// The session belongs to `agy`, which the user keeps using.
    fn revoke<'a>(&'a self, _: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(async { Ok(()) })
    }
}

async fn run(
    runner: &Runner,
    program: &Program,
    args: &'static [&'static str],
) -> Result<Output, RunError> {
    let command = Command {
        program,
        args,
        env: &[],
    };
    runner.run(command).await
}

fn installed() -> Result<Program, UntrustedProgram> {
    let data = env::var_os("LOCALAPPDATA").ok_or(UntrustedProgram::Missing)?;
    let folder = Path::new(&data).join("agy");
    Program::verify(&folder.join(r"bin\agy.exe"), &[folder])
}

fn version(output: &[u8]) -> Option<(u32, u32, u32)> {
    let text = std::str::from_utf8(output).ok()?.trim();
    let mut parts = text.splitn(3, '.').map(|part| part.parse().ok());
    Some((parts.next()??, parts.next()??, parts.next()??))
}

/// The texts are not documented. They were seen with 1.6.1 on 2026-12-22, without a connection. How a missing
/// session looks is not known, so it is only a failure of the provider.
fn failure(errors: &[u8]) -> SyncErrorKind {
    let text = String::from_utf8_lossy(errors);
    if text.contains("dial tcp") || text.contains("no such host") {
        SyncErrorKind::Offline
    } else {
        SyncErrorKind::Upstream
    }
}

fn measurements(
    output: &[u8],
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, ProviderError> {
    let changed = || ProviderError::from(SyncErrorKind::UnexpectedFormat);
    let answer: Answer = serde_json::from_slice(output).map_err(|_| changed())?;
    if answer.status != "SUCCESS" || answer.command.name != "usage" {
        return Err(changed());
    }
    let mut seen = HashSet::new();
    let mut list = Vec::new();
    for group in answer.command.data.groups {
        for bucket in group.buckets {
            if !seen.insert(bucket.id.clone()) {
                return Err(changed());
            }
            list.push(measurement(&group.name, &bucket, account, now).map_err(|_| changed())?);
        }
    }
    if list.is_empty() {
        return Err(SyncErrorKind::NotEntitled.into());
    }
    Ok(list)
}

fn measurement(
    group: &str,
    bucket: &Bucket,
    account: AccountId,
    now: UtcDateTime,
) -> Result<QuotaMeasurement, DomainError> {
    let reading = match bucket.remaining_fraction {
        None => Known::Unknown(UnknownReason::NotReported),
        Some(fraction) => Known::Known(Reading::new(
            Unit::Percent,
            Amounts {
                remaining: Some(Amount::from_f64(fraction * 100.0)?),
                ..Amounts::default()
            },
        )?),
    };
    // With everything left, the reset is always one week after the read.
    let unused = bucket.remaining_fraction.is_some_and(|left| left >= 1.0);
    let reset = match &bucket.reset_time {
        _ if unused => Known::Unknown(UnknownReason::WindowNotStarted),
        None => Known::Unknown(UnknownReason::NotReported),
        Some(text) => OffsetDateTime::parse(text, &Rfc3339).map_or(
            Known::Unknown(UnknownReason::ParseFailed),
            |at| {
                Known::Known(Reset {
                    at: at.to_utc(),
                    precision: ResetPrecision::Exact,
                })
            },
        ),
    };
    let kind = match bucket.window.as_deref() {
        Some("weekly") => WindowKind::Weekly,
        // How the five-hour limit is written was never seen.
        _ => WindowKind::Other,
    };
    QuotaMeasurement::new(
        account,
        QuotaWindow {
            key: WindowKey::new(format!("antigravity/{}", bucket.id))?,
            kind,
            scope: if group.is_empty() {
                Scope::Product
            } else {
                Scope::ModelGroup(group.to_owned())
            },
            unit: Unit::Percent,
            pool: None,
        },
        reading,
        reset,
        SourceClass::Official,
        Validity::new(now, now.saturating_add(STALE_AFTER))?,
    )
}

#[cfg(test)]
mod tests {
    use time::macros::utc_datetime;

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);
    const REAL: &str = include_str!("../fixtures/antigravity/usage-1.6.1.json");

    fn read(text: &str) -> Result<Vec<QuotaMeasurement>, SyncErrorKind> {
        measurements(text.as_bytes(), AccountId::new(uuid::Uuid::nil()), NOW).map_err(|e| e.kind)
    }

    #[test]
    fn an_unused_limit_shows_no_countdown() {
        let list = read(REAL).unwrap();
        assert_eq!(list.len(), 1);
        let (window, reset) = (list[0].window(), list[0].reset());
        assert_eq!(window.key.as_str(), "antigravity/gemini-weekly");
        assert_eq!(window.kind, WindowKind::Weekly);
        assert_eq!(window.scope, Scope::ModelGroup("Gemini Models".into()));
        assert_eq!(
            reset.unknown_reason(),
            Some(UnknownReason::WindowNotStarted)
        );

        let used = read(&REAL.replace("\"remaining_fraction\": 1", "\"remaining_fraction\": 0.25"));
        let used = &used.unwrap()[0];
        let left = used.last_reading().known().unwrap().percent_left();
        assert_eq!(left, Amount::from_f64(25.0).ok());
        assert_eq!(
            used.reset().known().unwrap().at,
            utc_datetime!(2026-12-29 3:26)
        );
    }

    #[test]
    fn missing_facts_are_unknown() {
        let list = read(
            r#"{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[
            {"name":"A","buckets":[{"id":"a"},{"id":"b","window":"new","remaining_fraction":0.5,"reset_time":"soon"}]}]}}}"#,
        )
        .unwrap();
        assert_eq!(
            list[0].last_reading().unknown_reason(),
            Some(UnknownReason::NotReported)
        );
        assert_eq!(list[1].window().kind, WindowKind::Other);
        assert_eq!(
            list[1].reset().unknown_reason(),
            Some(UnknownReason::ParseFailed)
        );
    }

    #[test]
    fn a_changed_answer_is_an_error() {
        for (from, to) in [
            ("SUCCESS", "ERROR"),
            ("\"usage\",", "\"other\","),
            ("\"remaining_fraction\": 1", "\"remaining_fraction\": 1.5"),
            ("\"remaining_fraction\": 1", "\"remaining_fraction\": \"1\""),
            ("\"groups\"", "\"sets\""),
            // The same limit twice.
            (
                "\"buckets\": [",
                r#""buckets": [{"id":"gemini-weekly","window":"weekly","remaining_fraction":1},"#,
            ),
        ] {
            let text = REAL.replace(from, to);
            assert_ne!(text, REAL, "{from}");
            assert_eq!(read(&text), Err(SyncErrorKind::UnexpectedFormat), "{to}");
        }
        assert_eq!(
            read(r#"{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[]}}}"#),
            Err(SyncErrorKind::NotEntitled)
        );
    }

    #[test]
    fn versions_are_compared_as_numbers() {
        for (text, new_enough) in [
            ("1.6.1\n", true),
            ("1.10.0", true),
            ("2.0.0", true),
            ("1.6.0", false),
            ("1.5.22", false),
            ("agy 1.6.1", false),
            ("", false),
        ] {
            let found = version(text.as_bytes()).is_some_and(|v| v >= OLDEST);
            assert_eq!(found, new_enough, "{text}");
        }
    }
}
