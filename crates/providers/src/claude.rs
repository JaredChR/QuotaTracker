//! `Claude` through `claude -p /usage`, the official command of Claude Code (ADR-0019). The report is documented
//! at <https://code.claude.com/docs/en/agent-sdk/typescript> (`SDKUsageReport`, experimental), read on
//! 2026-12-23. That the CLI prints it too was seen with 2.1.354.
//!
//! It uses the session that the user already has in Claude Code. This app never signs in or out, and never
//! sees the session. The command sends no prompt to a model and spends no quota.

use std::{
    env,
    ffi::OsString,
    path::{Path, PathBuf},
    sync::Arc,
};

use app_core::{
    Account, BoxFuture, Clock, ProviderAdapter, ProviderError, SyncErrorKind, Transport,
};
use cli_runner::{Command, Limits, Output, Program, Runner, UntrustedProgram};
use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind,
};
use serde::Deserialize;
use serde_json::Value;
use time::{Duration, OffsetDateTime, UtcDateTime, format_description::well_known::Rfc3339};

use crate::cli::{Tool, run_error};

/// Identifier of `Claude`.
pub const CLAUDE: &str = "anthropic-claude";
/// The oldest version that was tested.
const OLDEST: (u32, u32, u32) = (2, 1, 354);
/// The first run after an update of Claude Code took 11 seconds.
const TIME: std::time::Duration = std::time::Duration::from_secs(60);
/// Three times the default interval, so that one failed sync does not mark the value as old.
const STALE_AFTER: Duration = Duration::minutes(45);
/// Clock differences up to this size are normal.
const TOLERANCE: Duration = Duration::minutes(5);

/// Nothing of the user runs: no hooks, plugins, tools or MCP servers. No session is saved.
const USAGE: &[&str] = &[
    "-p",
    "/usage",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--safe-mode",
    "--strict-mcp-config",
    "--tools",
    "",
    "--settings",
    r#"{"disableAllHooks":true,"remoteControlAtStartup":false}"#,
];
const SESSION: &[&str] = &["auth", "status", "--json"];

/// Adapter of `Claude`. There is one account, the one of Claude Code on this computer.
pub struct Claude {
    id: ProviderId,
    tool: Tool,
    runner: Runner,
    clock: Arc<dyn Clock>,
}

/// One line of the answer. Only the reply to the command has a report.
#[derive(Deserialize)]
struct Line {
    #[serde(rename = "type")]
    kind: String,
    usage_report: Option<Value>,
}

#[derive(Deserialize)]
struct Report {
    rate_limits: Option<RateLimits>,
}

#[derive(Deserialize)]
struct RateLimits {
    limits: Option<Vec<Limit>>,
}

#[derive(Deserialize)]
struct Limit {
    kind: String,
    group: String,
    /// The part that was used.
    percent: f64,
    resets_at: Option<String>,
    scope: Option<LimitScope>,
}

#[derive(Deserialize)]
struct LimitScope {
    model: Option<Named>,
    surface: Option<Named>,
}

#[derive(Deserialize)]
struct Named {
    display_name: String,
}

/// The rest of this answer has personal data and is not read.
#[derive(Deserialize)]
struct Session {
    #[serde(rename = "loggedIn")]
    logged_in: bool,
}

impl Claude {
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
        let limits = Limits {
            deadline: TIME,
            ..Limits::default()
        };
        Ok(Self {
            id: ProviderId::new(CLAUDE).map_err(|_| SyncErrorKind::Internal)?,
            tool: Tool::new(work_dir.clone(), OLDEST, find),
            runner: Runner::new(work_dir, limits),
            clock,
        })
    }

    /// The program that this module runs, to show it to the user.
    #[must_use]
    pub fn tool(&self) -> Option<PathBuf> {
        self.tool.path()
    }

    /// Whether the CLI is installed and has the command.
    ///
    /// # Errors
    /// Fails with [`SyncErrorKind::CliMissing`] or [`SyncErrorKind::CliOutdated`].
    pub async fn check_installed(&self) -> Result<(), ProviderError> {
        self.tool.program().await.map(drop)
    }

    async fn run(
        &self,
        program: &Program,
        args: &'static [&'static str],
    ) -> Result<Output, ProviderError> {
        let mut env: Vec<(&'static str, OsString)> = vec![("DISABLE_AUTOUPDATER", "1".into())];
        // Where the user moved the settings and the session of Claude Code.
        if let Some(dir) = env::var_os("CLAUDE_CONFIG_DIR").filter(|dir| !dir.is_empty()) {
            env.push(("CLAUDE_CONFIG_DIR", dir));
        }
        let command = Command {
            program,
            args,
            env: &env,
        };
        self.runner.run(command).await.map_err(run_error)
    }

    async fn read(&self, account: AccountId) -> Result<Vec<QuotaMeasurement>, ProviderError> {
        let program = self.tool.program().await?;
        let output = self.run(&program, USAGE).await?;
        if output.code != Some(0) {
            return Err(SyncErrorKind::Upstream.into());
        }
        if let Some(report) = report(&output.stdout)? {
            return measurements(report, account, self.clock.now());
        }
        // Without a claude.ai session the command answers with its costs, and does not say why.
        let output = self.run(&program, SESSION).await?;
        let session: Session =
            serde_json::from_slice(&output.stdout).map_err(|_| SyncErrorKind::UnexpectedFormat)?;
        Err(if session.logged_in {
            SyncErrorKind::NotEntitled
        } else {
            SyncErrorKind::AuthExpired
        }
        .into())
    }
}

impl ProviderAdapter for Claude {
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

    /// The session belongs to Claude Code, which the user keeps using.
    fn revoke<'a>(&'a self, _: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(async { Ok(()) })
    }
}

/// Where the native installer puts it: <https://code.claude.com/docs/en/setup>.
fn installed() -> Result<Program, UntrustedProgram> {
    let home = env::var_os("USERPROFILE").ok_or(UntrustedProgram::Missing)?;
    let local = Path::new(&home).join(".local");
    let locations = [local.join("bin"), local.join(r"share\claude")];
    Program::verify(&local.join(r"bin\claude.exe"), &locations)
}

/// `None` when Claude Code answered without the limits of a plan.
fn report(output: &[u8]) -> Result<Option<Report>, ProviderError> {
    let changed = || ProviderError::from(SyncErrorKind::UnexpectedFormat);
    let mut answered = false;
    for line in output.split(|byte| *byte == b'\n') {
        if line.trim_ascii().is_empty() {
            continue;
        }
        let line: Line = serde_json::from_slice(line).map_err(|_| changed())?;
        if let Some(report) = line.usage_report {
            return serde_json::from_value(report)
                .map(Some)
                .map_err(|_| changed());
        }
        answered |= line.kind == "result";
    }
    if answered { Ok(None) } else { Err(changed()) }
}

fn measurements(
    report: Report,
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, ProviderError> {
    // Without a connection the text still has the last values, with no hint that they are old. This has none.
    let limits = report
        .rate_limits
        .and_then(|limits| limits.limits)
        .ok_or(SyncErrorKind::Upstream)?;
    if limits.is_empty() {
        return Err(SyncErrorKind::NotEntitled.into());
    }
    let mut list: Vec<QuotaMeasurement> = Vec::new();
    for limit in limits {
        let new = measurement(limit, account, now).map_err(|_| SyncErrorKind::UnexpectedFormat)?;
        if list.iter().any(|old| old.window().key == new.window().key) {
            return Err(SyncErrorKind::UnexpectedFormat.into());
        }
        list.push(new);
    }
    Ok(list)
}

fn measurement(
    limit: Limit,
    account: AccountId,
    now: UtcDateTime,
) -> Result<QuotaMeasurement, DomainError> {
    let five_hours = WindowKind::Rolling { minutes: 300 };
    let (key, kind, scope) = match limit.kind.as_str() {
        // Claude Code itself calls it "of 5h" in the text of the same answer.
        "session" => ("claude/300".into(), five_hours, Scope::Product),
        "weekly_all" => ("claude/10080".into(), WindowKind::Weekly, Scope::Product),
        // It applies to a part of the use, or its meaning is not known. Its name says which one.
        other => {
            let named = limit.scope.and_then(|scope| scope.model.or(scope.surface));
            let name = named.map_or_else(|| other.to_owned(), |named| named.display_name);
            let kind = if limit.group == "weekly" {
                WindowKind::Weekly
            } else {
                WindowKind::Other
            };
            let key = format!("claude/{}/{}", slug(other), slug(&name));
            (key, kind, Scope::ModelGroup(name))
        }
    };
    let reset = match &limit.resets_at {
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
    let longest = match kind {
        WindowKind::Rolling { minutes } => Some(Duration::minutes(minutes.into())),
        WindowKind::Weekly => Some(Duration::WEEK),
        _ => None,
    };
    // A limit that ends later than it can last is not the one that this module takes it for.
    if let (Some(longest), Some(reset)) = (longest, reset.known())
        && reset.at > now + longest + TOLERANCE
    {
        return Err(DomainError::InvalidValidity);
    }
    let reading = Reading::new(
        Unit::Percent,
        Amounts {
            used: Some(Amount::from_f64(limit.percent)?),
            ..Amounts::default()
        },
    )?;
    QuotaMeasurement::new(
        account,
        QuotaWindow {
            key: WindowKey::new(key)?,
            kind,
            scope,
            unit: Unit::Percent,
            pool: None,
        },
        Known::Known(reading),
        reset,
        SourceClass::Official,
        Validity::new(now, now.saturating_add(STALE_AFTER))?,
    )
}

/// A name in the characters that a key accepts.
fn slug(name: &str) -> String {
    name.to_ascii_lowercase()
        .replace(|c: char| !c.is_ascii_alphanumeric(), "-")
}

#[cfg(test)]
mod tests {
    use time::macros::utc_datetime;

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);
    const REAL: &str = include_str!("../fixtures/claude/usage-2.1.354.jsonl");

    fn read(text: &str) -> Result<Vec<QuotaMeasurement>, SyncErrorKind> {
        let read = || {
            let report = report(text.as_bytes())?.ok_or(SyncErrorKind::NotEntitled)?;
            measurements(report, AccountId::new(uuid::Uuid::nil()), NOW)
        };
        read().map_err(|error: ProviderError| error.kind)
    }

    #[test]
    fn the_two_limits_of_a_plan_are_read() {
        let list = read(REAL).unwrap();
        let kinds: Vec<_> = list.iter().map(|m| m.window().kind).collect();
        assert_eq!(
            kinds,
            [WindowKind::Rolling { minutes: 300 }, WindowKind::Weekly]
        );
        let left = list[0].last_reading().known().unwrap().percent_left();
        assert_eq!(left, Amount::from_f64(28.0).ok());
        assert_eq!(
            list[0].reset().known().unwrap().at,
            utc_datetime!(2026-12-22 16:50)
        );
    }

    #[test]
    fn a_limit_of_one_model_keeps_its_name() {
        let limit = r#"{"kind":"weekly_scoped","group":"weekly","percent":5,"resets_at":null,"scope":{"model":{"display_name":"Model 5.x"},"surface":null}},"#;
        let list = read(&REAL.replace("\"limits\":[", &format!("\"limits\":[{limit}"))).unwrap();
        assert_eq!(list.len(), 3);
        let window = list[0].window();
        assert_eq!(window.key.as_str(), "claude/weekly-scoped/model-5-x");
        assert_eq!(window.scope, Scope::ModelGroup("Model 5.x".into()));
        assert_eq!(window.kind, WindowKind::Weekly);
        assert_eq!(
            list[0].reset().unknown_reason(),
            Some(UnknownReason::NotReported)
        );

        let list = read(
            &REAL
                .replace("weekly_all", "new_kind")
                .replace("\"group\":\"weekly\"", "\"group\":\"new\""),
        );
        let window = list.unwrap()[1].window().clone();
        assert_eq!(window.kind, WindowKind::Other);
        assert_eq!(window.scope, Scope::ModelGroup("new_kind".into()));
    }

    #[test]
    fn values_that_cannot_be_trusted_are_errors() {
        use SyncErrorKind::{NotEntitled, UnexpectedFormat, Upstream};
        let limits = REAL.find("[{\"kind\"").unwrap()..REAL.find("],\"extra").unwrap() + 1;
        let with = |new: &str| {
            let mut text = REAL.to_owned();
            text.replace_range(limits.clone(), new);
            read(&text)
        };
        // The text of the answer still has a percentage in both cases.
        assert_eq!(with("null"), Err(Upstream));
        assert_eq!(with("[]"), Err(NotEntitled));
        for (from, to) in [
            ("\"percent\":72", "\"percent\":101"),
            ("\"percent\":72", "\"used\":72"),
            ("weekly_all", "session"),
            // More than five hours away.
            ("2026-12-22T16:50", "2026-12-22T18:50"),
            ("{\"type\":\"system\"", "text"),
        ] {
            let text = REAL.replace(from, to);
            assert_ne!(text, REAL, "{from}");
            assert_eq!(read(&text), Err(UnexpectedFormat), "{to}");
        }
        assert_eq!(read(""), Err(UnexpectedFormat));
    }
}
