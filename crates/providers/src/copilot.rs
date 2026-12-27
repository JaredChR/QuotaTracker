//! `GitHub Copilot` through the official CLI, started as the official SDK does:
//! <https://github.com/github/copilot-sdk/blob/main/nodejs/src/client.ts>, read on 2026-12-22. The method
//! `account.getQuota` is documented at
//! <https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing>.
//!
//! The CLI owns the session. This module never sees a token.

use std::{
    env,
    ffi::OsString,
    fs, io,
    path::{Path, PathBuf},
    sync::Arc,
};

use app_core::{
    Account, BoxFuture, Clock, Identity, ProfileStore, ProviderAdapter, ProviderError,
    SyncErrorKind, Transport,
};
use cli_runner::{Command, Limits, Program, RunError, Runner, Session, UntrustedProgram};
use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind, next_month_start,
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use time::{Duration, OffsetDateTime, UtcDateTime, format_description::well_known::Rfc3339};

use crate::cli::{self, Find, SIGN_IN_TIME, SignInError, internal, parse, remove_home, run_error};

/// Identifier of `GitHub Copilot`.
pub const COPILOT: &str = "github-copilot";
/// The CLI repeats an answer for 46 to 85 minutes, so a shorter time would call a normal value old.
const STALE_AFTER: Duration = Duration::minutes(90);
/// The program that `winget` installs.
const PROGRAM: &str = "copilot.exe";
/// The official page where the user types the code.
const SIGN_IN_PAGE: &str = "https://github.com/login/device";
/// Where the CLI keeps a token if Windows cannot. Otherwise it only says who signed in.
const CONFIG: &str = "config.json";
/// How every token of GitHub starts:
/// <https://github.blog/engineering/platform-security/behind-githubs-new-authentication-token-formats/>.
const TOKENS: [&[u8]; 6] = [b"gho_", b"ghu_", b"ghp_", b"ghs_", b"ghr_", b"github_pat_"];

/// Adapter of `GitHub Copilot`. Each account has its own directory.
pub struct Copilot<P> {
    id: ProviderId,
    profiles: P,
    find: Box<Find>,
    runner: Runner,
    /// Apart, so that a person who is signing in does not stop the other syncs.
    sign_in_runner: Runner,
    clock: Arc<dyn Clock>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Auth {
    is_authenticated: bool,
    #[serde(rename = "authType")]
    kind: Option<String>,
    login: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Quota {
    quota_snapshots: Snapshots,
}

/// The other limits, for chat and completions, are unlimited in every individual plan.
#[derive(Deserialize)]
struct Snapshots {
    premium_interactions: Option<Snapshot>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    is_unlimited_entitlement: bool,
    entitlement_requests: f64,
    used_requests: f64,
    /// Documented as the reset, but it is when the CLI asked GitHub. The CLI repeats an answer for a while,
    /// also without a connection, and this is the only sign of its age. Seen with 1.0.103 on 2026-12-22.
    reset_date: Option<String>,
    /// AI credits, which replaced the premium requests on 2026-06-01.
    #[serde(default)]
    token_based_billing: bool,
}

impl<P: ProfileStore> Copilot<P> {
    /// Creates the adapter. `work_dir` is an empty directory of this app.
    ///
    /// # Errors
    /// Fails only if a constant of this module is wrong.
    pub fn new(
        profiles: P,
        work_dir: PathBuf,
        clock: Arc<dyn Clock>,
    ) -> Result<Self, ProviderError> {
        Self::with_program(profiles, work_dir, clock, installed)
    }

    /// Creates the adapter with another way to find the program. For tests.
    ///
    /// # Errors
    /// Fails only if a constant of this module is wrong.
    pub fn with_program(
        profiles: P,
        work_dir: PathBuf,
        clock: Arc<dyn Clock>,
        find: impl Fn() -> Result<Program, UntrustedProgram> + Send + Sync + 'static,
    ) -> Result<Self, ProviderError> {
        let sign_in = Limits {
            deadline: SIGN_IN_TIME,
            ..Limits::default()
        };
        Ok(Self {
            id: ProviderId::new(COPILOT).map_err(|_| SyncErrorKind::Internal)?,
            profiles,
            find: Box::new(find),
            runner: Runner::new(work_dir.clone(), Limits::default()).at_once(cli::AT_ONCE),
            sign_in_runner: Runner::new(work_dir, sign_in),
            clock,
        })
    }

    /// The program that this module runs, to show it to the user.
    #[must_use]
    pub fn tool(&self) -> Option<PathBuf> {
        (self.find)().ok().map(|program| program.path().to_owned())
    }

    /// Whether the CLI is installed where this module looks for it.
    ///
    /// # Errors
    /// Fails with [`SyncErrorKind::CliMissing`].
    pub fn check_installed(&self) -> Result<(), ProviderError> {
        self.program().map(drop)
    }

    /// Signs in with a code that the user types on a page of GitHub. `show` receives the page and the code, and
    /// says whether the page was opened. Dropping the future cancels the sign-in.
    ///
    /// The CLI could open the browser itself, but then the browser would end together with the CLI.
    ///
    /// # Errors
    /// Fails when the user does not complete it or the CLI cannot keep the session safe.
    pub async fn sign_in(
        &self,
        id: AccountId,
        show: impl FnOnce(&str, &str) -> bool + Send,
    ) -> Result<Identity, SignInError> {
        let home = self.home(id)?;
        let mut session = self
            .open(&self.sign_in_runner, &home, &["login", "--device-code"])
            .await?;
        let mut show = Some(show);
        // The program ends when GitHub answers.
        loop {
            let line = match session.read_line().await {
                Ok(line) => line,
                Err(RunError::Closed) => break,
                Err(error) => return Err(run_error(error).into()),
            };
            let line = String::from_utf8_lossy(&line).into_owned();
            if line.contains("://")
                && let Some(show) = show.take()
            {
                let code = code_of(&line).ok_or(SignInError::UnknownAddress)?;
                if !show(SIGN_IN_PAGE, code) {
                    return Err(SignInError::Browser);
                }
            }
        }
        session.finish().await;
        if show.is_some() {
            // It ended without a code, so it does not know how to give one.
            return Err(SyncErrorKind::CliOutdated.into());
        }
        if has_token(&home)? {
            remove_home(&home)?;
            return Err(SignInError::PlainText);
        }
        let mut talk = self.talk(&home).await?;
        let login = talk.login().await?;
        talk.session.finish().await;
        login.map(Identity::new).ok_or(SignInError::NotCompleted)
    }

    /// Who the session of an account belongs to. `None` also when it cannot be known.
    pub async fn identity(&self, id: AccountId) -> Option<Identity> {
        let home = self.home(id).ok()?;
        let mut talk = self.talk(&home).await.ok()?;
        let login = talk.login().await.ok()?;
        talk.session.finish().await;
        login.map(Identity::new)
    }

    fn program(&self) -> Result<Program, ProviderError> {
        (self.find)().map_err(|_| SyncErrorKind::CliMissing.into())
    }

    fn home(&self, id: AccountId) -> Result<PathBuf, ProviderError> {
        let home = cli::home(&self.profiles, id, "copilot")?;
        fs::create_dir_all(home.join("empty-gh")).map_err(internal)?;
        Ok(home)
    }

    async fn open(
        &self,
        runner: &Runner,
        home: &Path,
        args: &'static [&'static str],
    ) -> Result<Session, ProviderError> {
        let program = self.program()?;
        // Without its configuration, `gh` cannot lend the account of the user.
        let env = [
            ("COPILOT_HOME", OsString::from(home)),
            ("GH_CONFIG_DIR", OsString::from(home.join("empty-gh"))),
        ];
        let command = Command {
            program: &program,
            args,
            env: &env,
        };
        runner.open(command).await.map_err(run_error)
    }

    async fn talk(&self, home: &Path) -> Result<Talk, ProviderError> {
        let args = &["--headless", "--no-auto-update", "--stdio"];
        let session = self.open(&self.runner, home, args).await?;
        Ok(Talk { session, last: 0 })
    }

    async fn read(&self, account: AccountId) -> Result<Vec<QuotaMeasurement>, ProviderError> {
        let home = self.home(account)?;
        if has_token(&home)? {
            return Err(SyncErrorKind::AuthExpired.into());
        }
        let mut talk = self.talk(&home).await?;
        // It answers without a connection too.
        if talk.login().await?.is_none() {
            return Err(SyncErrorKind::AuthExpired.into());
        }
        let quota = talk.call("account.getQuota").await?;
        talk.session.finish().await;
        measurements(quota, account, self.clock.now())
    }
}

impl<P: ProfileStore + Send + Sync> ProviderAdapter for Copilot<P> {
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

    /// Makes the profile forget who signed in. The CLI keeps one credential for each GitHub user, also for the
    /// normal Copilot of the same user, so signing out here could sign that one out too.
    fn revoke<'a>(&'a self, account: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(async move { remove_home(&self.home(account.id)?) })
    }
}

/// A conversation in JSON-RPC with a header before each message, as in the Language Server Protocol.
struct Talk {
    session: Session,
    last: u64,
}

impl Talk {
    /// The user who signed in to this profile, or `None` when nobody did.
    async fn login(&mut self) -> Result<Option<String>, ProviderError> {
        let auth: Auth = self.call("auth.getStatus").await?;
        if !auth.is_authenticated {
            return Ok(None);
        }
        // Any other source, such as `gh-cli`, is an account that the user did not choose here.
        if auth.kind.as_deref() != Some("user") {
            return Err(SyncErrorKind::Internal.into());
        }
        auth.login
            .map(Some)
            .ok_or(SyncErrorKind::UnexpectedFormat.into())
    }

    async fn call<T: DeserializeOwned>(
        &mut self,
        method: &'static str,
    ) -> Result<T, ProviderError> {
        self.last += 1;
        let body = json!({ "jsonrpc": "2.0", "id": self.last, "method": method, "params": {} })
            .to_string();
        let message = format!("Content-Length: {}\r\n\r\n{body}", body.len());
        self.session
            .send(message.as_bytes())
            .await
            // A CLI without these options ends at once.
            .map_err(|error| self.ended(error))?;
        loop {
            let mut answer = self.receive().await?;
            if answer.get("method").is_some() || answer["id"] != self.last {
                continue;
            }
            if let Some(error) = answer.get("error") {
                return Err(rpc_error(error).into());
            }
            return parse(answer["result"].take());
        }
    }

    async fn receive(&mut self) -> Result<Value, ProviderError> {
        let mut length = None;
        loop {
            let line = self.session.read_line().await;
            let line = line.map_err(|error| self.ended(error))?;
            if line.is_empty() {
                break;
            }
            let line = String::from_utf8_lossy(&line).to_ascii_lowercase();
            if let Some(value) = line.strip_prefix("content-length:") {
                length = value.trim().parse().ok();
            }
        }
        let length = length.ok_or(SyncErrorKind::UnexpectedFormat)?;
        let body = self.session.read_exact(length).await.map_err(run_error)?;
        serde_json::from_slice(&body).map_err(|_| SyncErrorKind::UnexpectedFormat.into())
    }

    fn ended(&self, error: RunError) -> ProviderError {
        match error {
            RunError::Closed if self.last == 1 => SyncErrorKind::CliOutdated.into(),
            error => run_error(error),
        }
    }
}

/// The texts are not documented; they were seen with 1.0.103 on 2026-12-22.
fn rpc_error(error: &Value) -> SyncErrorKind {
    let text = error["message"].as_str().unwrap_or_default();
    match error["code"].as_i64() {
        Some(-32601) => SyncErrorKind::CliOutdated,
        _ if text.contains("Not authenticated") => SyncErrorKind::AuthExpired,
        _ => SyncErrorKind::Upstream,
    }
}

/// Finds the program that `winget` installs. The one of npm is a script and would need Node.js.
fn installed() -> Result<Program, UntrustedProgram> {
    let data = env::var_os("LOCALAPPDATA").ok_or(UntrustedProgram::Missing)?;
    let winget = Path::new(&data).join(r"Microsoft\WinGet");
    let links = winget.join("Links");
    let package = winget.join(r"Packages\GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe");
    installed_in(&links, &package)
}

/// Without the right to make links, `winget` leaves the program only in the folder of the package.
/// <https://github.com/microsoft/winget-cli/blob/master/src/AppInstallerCLICore/PortableInstaller.cpp>, 2026-12-26.
fn installed_in(links: &Path, package: &Path) -> Result<Program, UntrustedProgram> {
    let trusted = [links.to_owned(), package.to_owned()];
    match Program::verify(&links.join(PROGRAM), &trusted) {
        Err(UntrustedProgram::Missing) => Program::verify(&package.join(PROGRAM), &trusted),
        other => other,
    }
}

/// The code of a line such as "visit `<page>` and enter code ABCD-1234".
fn code_of(line: &str) -> Option<&str> {
    let mut words = line.split_whitespace();
    if words.find(|word| word.contains("://"))? != SIGN_IN_PAGE {
        return None;
    }
    let code = words.next_back()?.trim_end_matches('.');
    let (left, right) = code.split_once('-')?;
    let valid = |part: &str| {
        part.len() == 4
            && part
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    };
    (valid(left) && valid(right)).then_some(code)
}

/// Whether the CLI could not use Windows Credential Manager. Only looks for the marks of a token.
fn has_token(home: &Path) -> Result<bool, ProviderError> {
    match fs::read(home.join(CONFIG)) {
        Ok(bytes) => Ok(TOKENS
            .iter()
            .any(|mark| bytes.windows(mark.len()).any(|part| part == *mark))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(internal(error)),
    }
}

fn measurements(
    quota: Quota,
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, ProviderError> {
    let snapshot = quota.quota_snapshots.premium_interactions;
    match snapshot {
        // There is no limit to show.
        None => Err(SyncErrorKind::NotEntitled.into()),
        Some(snapshot) if snapshot.is_unlimited_entitlement => {
            Err(SyncErrorKind::NotEntitled.into())
        }
        Some(snapshot) => measurement(&snapshot, account, now)
            .map(|one| vec![one])
            .map_err(|_| SyncErrorKind::UnexpectedFormat.into()),
    }
}

fn measurement(
    snapshot: &Snapshot,
    account: AccountId,
    now: UtcDateTime,
) -> Result<QuotaMeasurement, DomainError> {
    // If it becomes a real reset, it is in the future and the answer counts as new.
    let observed = snapshot
        .reset_date
        .as_deref()
        .and_then(|text| OffsetDateTime::parse(text, &Rfc3339).ok())
        .and_then(|at| UtcDateTime::from_unix_timestamp(at.unix_timestamp()).ok())
        .map_or(now, |asked| asked.min(now));
    let unit = if snapshot.token_based_billing {
        Unit::Credits
    } else {
        Unit::Requests
    };
    let reading = Reading::new(
        unit.clone(),
        Amounts {
            used: Some(Amount::from_f64(snapshot.used_requests)?),
            limit: Some(Amount::from_f64(snapshot.entitlement_requests)?),
            remaining: None,
        },
    )?;
    QuotaMeasurement::new(
        account,
        QuotaWindow {
            key: WindowKey::new(format!("copilot/monthly/{}", unit.to_text()))?,
            kind: WindowKind::Monthly,
            scope: Scope::Product,
            unit,
            pool: None,
        },
        Known::Known(reading),
        // Rule of GitHub: the first day of the month, 00:00 UTC.
        // https://docs.github.com/en/copilot/concepts/billing/usage-based-billing-for-individuals
        next_month_start(observed).map_or(Known::Unknown(UnknownReason::NotReported), |at| {
            Known::Known(Reset {
                at,
                precision: ResetPrecision::Exact,
            })
        }),
        SourceClass::Official,
        Validity::new(observed, observed.saturating_add(STALE_AFTER))?,
    )
}

#[cfg(test)]
mod tests {
    use core_domain::Freshness;
    use time::macros::utc_datetime;

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);
    const REAL: &str = include_str!("../fixtures/copilot/quota-1.0.103.json");

    fn read(text: &str, now: UtcDateTime) -> Result<QuotaMeasurement, SyncErrorKind> {
        parse(serde_json::from_str(text).unwrap())
            .and_then(|quota| measurements(quota, AccountId::new(uuid::Uuid::nil()), now))
            .map(|mut list| list.remove(0))
            .map_err(|e| e.kind)
    }

    #[test]
    fn the_program_is_found_without_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let (links, package) = (dir.path().join("Links"), dir.path().join("package"));
        fs::create_dir(&package).unwrap();
        assert_eq!(
            installed_in(&links, &package).err(),
            Some(UntrustedProgram::Missing)
        );
        fs::write(package.join(PROGRAM), "").unwrap();
        let found = installed_in(&links, &package).unwrap();
        assert!(found.path().ends_with("package/copilot.exe"));
    }

    #[test]
    fn credits_and_requests_have_separate_histories() {
        let credits = read(REAL, NOW).unwrap();
        let requests = read(
            &REAL.replace(
                "\"tokenBasedBilling\": true",
                "\"tokenBasedBilling\": false",
            ),
            NOW,
        )
        .unwrap();
        assert_eq!(credits.window().key.as_str(), "copilot/monthly/credits");
        assert_eq!(requests.window().key.as_str(), "copilot/monthly/requests");
    }

    #[test]
    fn the_reset_is_the_first_of_the_month_and_never_the_reported_date() {
        let m = read(REAL, NOW).unwrap();
        assert_eq!(
            m.reset().known().unwrap().at,
            utc_datetime!(2027-01-01 0:00)
        );
        assert_eq!(m.window().unit, Unit::Credits);
        let left = m.last_reading().known().unwrap().percent_left();
        assert_eq!(left, Amount::from_f64(25.0).ok());
    }

    #[test]
    fn a_repeated_answer_keeps_its_age() {
        let m = read(REAL, NOW).unwrap();
        assert_eq!(m.validity().observed_at(), utc_datetime!(2026-12-22 11:50));
        assert_eq!(m.freshness(NOW), Freshness::Fresh);
        // The CLI repeats its answer for up to 85 minutes, which is normal.
        for (now, expected) in [
            (utc_datetime!(2026-12-22 13:15), Freshness::Fresh),
            (utc_datetime!(2026-12-22 13:21), Freshness::Stale),
        ] {
            assert_eq!(read(REAL, now).unwrap().freshness(now), expected);
        }
        // From another month it says nothing about this one.
        let january = utc_datetime!(2027-01-01 0:05);
        assert!(read(REAL, january).unwrap().current(january).is_none());
        // A real date in the future is not an age.
        let fixed = REAL.replace("2026-12-22T11", "2027-01-01T00");
        assert_eq!(read(&fixed, NOW).unwrap().validity().observed_at(), NOW);
    }

    #[test]
    fn spending_everything_is_exhausted_and_no_limit_is_not_a_number() {
        let used = REAL.replace("\"usedRequests\": 150", "\"usedRequests\": 230.5");
        let used = read(&used, NOW).unwrap();
        assert!(used.last_reading().known().unwrap().is_exhausted());
        let premium = REAL.replace(
            "\"isUnlimitedEntitlement\": false",
            "\"isUnlimitedEntitlement\": true",
        );
        assert_eq!(read(&premium, NOW), Err(SyncErrorKind::NotEntitled));
        let none = read(r#"{"quotaSnapshots":{}}"#, NOW);
        assert_eq!(none, Err(SyncErrorKind::NotEntitled));
    }

    #[test]
    fn a_changed_contract_is_an_error() {
        for (from, to) in [
            ("\"usedRequests\": 150", "\"usedRequests\": -1"),
            ("\"usedRequests\": 150", "\"usedRequests\": \"150\""),
            ("\"usedRequests\": 150", "\"spent\": 150"),
            ("quotaSnapshots", "snapshots"),
        ] {
            let text = REAL.replace(from, to);
            assert_eq!(
                read(&text, NOW),
                Err(SyncErrorKind::UnexpectedFormat),
                "{to}"
            );
        }
    }

    #[test]
    fn only_a_code_for_the_official_page_is_shown() {
        let line =
            |page: &str, code: &str| format!("To authenticate, visit {page} and enter code {code}");
        assert_eq!(code_of(&line(SIGN_IN_PAGE, "AB12-CD34")), Some("AB12-CD34"));
        for (page, code) in [
            ("https://github.com.evil.example/login/device", "AB12-CD34"),
            ("http://github.com/login/device", "AB12-CD34"),
            (SIGN_IN_PAGE, "ab12-cd34"),
            (SIGN_IN_PAGE, "AB12-cd34"),
            (SIGN_IN_PAGE, "AB12CD34"),
            (SIGN_IN_PAGE, "<script>"),
        ] {
            assert_eq!(code_of(&line(page, code)), None, "{page} {code}");
        }
        assert_eq!(code_of("Waiting for authorization..."), None);
    }
}
