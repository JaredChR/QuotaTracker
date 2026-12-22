//! `Codex` through the official CLI. Contract: <https://learn.chatgpt.com/docs/app-server>, read on 2026-12-22,
//! and the schema that `codex` 0.175.0 generates.
//!
//! The CLI owns the session. This module never sees a token.

use std::{
    env,
    ffi::OsString,
    fs, io,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration as StdDuration,
};

use app_core::{
    Account, BoxFuture, Clock, Identity, ProfileStore, ProviderAdapter, ProviderError,
    SyncErrorKind, Transport,
};
use cli_runner::{Command, Limits, Program, RunError, Runner, Session, UntrustedProgram};
use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind,
};
use reqwest::Url;
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use time::{Duration, UtcDateTime};

/// Identifier of `Codex`.
pub const CODEX: &str = "openai-codex";
/// The limit of normal use. Others belong to single models and do not say how much is left in general.
const MAIN_LIMIT: &str = "codex";
/// Three times the default interval, so that one failed sync does not mark the value as old.
const STALE_AFTER: Duration = Duration::minutes(45);
/// Time to sign in with the browser, with a second factor if there is one.
const SIGN_IN_TIME: StdDuration = StdDuration::from_secs(600);
/// `auth.openai.com` is the real one with 0.175.0. The documentation shows `chatgpt.com`.
const SIGN_IN_HOSTS: [&str; 2] = ["auth.openai.com", "chatgpt.com"];
/// Makes the CLI use Windows Credential Manager instead of a file.
const CONFIG: &str = "cli_auth_credentials_store = \"keyring\"\n";
/// Where the CLI would keep its credentials in plain text.
const PLAIN_TEXT: &str = "auth.json";
const WEEK: i64 = 7 * 24 * 60;

type Find = dyn Fn() -> Result<Program, UntrustedProgram> + Send + Sync;

/// Adapter of `Codex`. Each account has its own directory, and so its own session.
pub struct Codex<P> {
    id: ProviderId,
    profiles: P,
    find: Box<Find>,
    runner: Runner,
    /// Apart, so that a person who is signing in does not stop the other syncs.
    sign_in_runner: Runner,
    clock: Arc<dyn Clock>,
}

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

#[derive(Deserialize)]
struct RateLimits {
    #[serde(rename = "ordinaryUsageAllowed")]
    allowed: Option<bool>,
    #[serde(rename = "rateLimits")]
    single: Snapshot,
    #[serde(rename = "rateLimitsByLimitId")]
    by_id: Option<std::collections::HashMap<String, Snapshot>>,
}

#[derive(Deserialize)]
struct Snapshot {
    primary: Option<Window>,
    secondary: Option<Window>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Window {
    used_percent: i32,
    #[serde(rename = "windowDurationMins")]
    minutes: Option<i64>,
    resets_at: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignIn {
    auth_url: String,
    login_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignInEnd {
    login_id: Option<String>,
    success: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccountAnswer {
    account: Option<AccountInfo>,
    user_id: Option<String>,
}

#[derive(Deserialize)]
struct AccountInfo {
    email: Option<String>,
}

impl<P: ProfileStore> Codex<P> {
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
            id: ProviderId::new(CODEX).map_err(|_| SyncErrorKind::Internal)?,
            profiles,
            find: Box::new(find),
            runner: Runner::new(work_dir.clone(), Limits::default()),
            sign_in_runner: Runner::new(work_dir, sign_in),
            clock,
        })
    }

    /// Whether the CLI is installed where this module looks for it.
    ///
    /// # Errors
    /// Fails with [`SyncErrorKind::CliMissing`].
    pub fn check_installed(&self) -> Result<(), ProviderError> {
        self.program().map(drop)
    }

    /// Signs in with the browser of the user. `open` receives the address, which belongs to `OpenAI`, and
    /// says whether a browser was opened. Dropping the future cancels the sign-in.
    ///
    /// # Errors
    /// Fails when the user does not complete it or the CLI cannot keep the session safe.
    pub async fn sign_in(
        &self,
        id: AccountId,
        open: impl FnOnce(&str) -> bool + Send,
    ) -> Result<Identity, SignInError> {
        let home = self.home(id)?;
        let mut talk = self.talk(&self.sign_in_runner, &home).await?;
        let started: SignIn = talk
            .call("account/login/start", json!({ "type": "chatgpt" }))
            .await?;
        if !is_sign_in_page(&started.auth_url) {
            return Err(SignInError::UnknownAddress);
        }
        if !open(&started.auth_url) {
            return Err(SignInError::Browser);
        }
        loop {
            let end: SignInEnd = talk.notification("account/login/completed").await?;
            if end.login_id.as_ref() == Some(&started.login_id) {
                if end.success {
                    break;
                }
                return Err(SignInError::NotCompleted);
            }
        }
        let answer = talk.account().await?;
        if exists(&home.join(PLAIN_TEXT))? {
            let closed = talk.call::<Value>("account/logout", Value::Null).await;
            talk.session.finish().await;
            // Also when the CLI already did it.
            remove_file(&home.join(PLAIN_TEXT))?;
            closed?;
            return Err(SignInError::PlainText);
        }
        talk.session.finish().await;
        let account = answer.account.ok_or(SignInError::NotCompleted)?;
        identity(answer.user_id, account).ok_or(SyncErrorKind::UnexpectedFormat.into())
    }

    /// Who the session of an account belongs to. `None` also when it cannot be known, such as without a
    /// connection.
    pub async fn identity(&self, id: AccountId) -> Option<Identity> {
        let home = self.home(id).ok()?;
        let mut talk = self.talk(&self.runner, &home).await.ok()?;
        let answer = talk.account().await.ok()?;
        talk.session.finish().await;
        identity(answer.user_id, answer.account?)
    }

    fn program(&self) -> Result<Program, ProviderError> {
        (self.find)().map_err(|_| SyncErrorKind::CliMissing.into())
    }

    /// The directory of the CLI inside the profile, ready to use.
    fn home(&self, id: AccountId) -> Result<PathBuf, ProviderError> {
        let internal = |_| ProviderError::from(SyncErrorKind::Internal);
        let home = self
            .profiles
            .create(id)
            .map_err(|_| SyncErrorKind::Internal)?
            .join("codex");
        match fs::symlink_metadata(&home) {
            Ok(meta) if meta.is_dir() && !meta.is_symlink() => {}
            Ok(_) => return Err(SyncErrorKind::Internal.into()),
            Err(_) => fs::create_dir(&home).map_err(internal)?,
        }
        // Each time, so that nothing can turn the protection off.
        fs::write(home.join("config.toml"), CONFIG).map_err(internal)?;
        Ok(home)
    }

    async fn talk(&self, runner: &Runner, home: &Path) -> Result<Talk, ProviderError> {
        let program = self.program()?;
        let env = [("CODEX_HOME", OsString::from(home))];
        let command = Command {
            program: &program,
            args: &["app-server"],
            env: &env,
        };
        let session = runner.open(command).await.map_err(|e| run_error(&e))?;
        let mut talk = Talk { session, last: 0 };
        let client = json!({ "clientInfo": {
            "name": "cupo", "title": "Cupo", "version": env!("CARGO_PKG_VERSION"),
        }});
        // A CLI without this command ends at once.
        talk.call::<Value>("initialize", client)
            .await
            .map_err(|error| match error.kind {
                SyncErrorKind::Upstream => SyncErrorKind::CliOutdated.into(),
                _ => error,
            })?;
        talk.send(&json!({ "method": "initialized" })).await?;
        Ok(talk)
    }

    async fn read(&self, id: AccountId) -> Result<RateLimits, ProviderError> {
        let home = self.home(id)?;
        if exists(&home.join(PLAIN_TEXT))? {
            return Err(SyncErrorKind::AuthExpired.into());
        }
        let mut talk = self.talk(&self.runner, &home).await?;
        // `account/read` is of no use here: without a connection it answers that there is no account.
        let limits = talk.call("account/rateLimits/read", Value::Null).await?;
        talk.session.finish().await;
        Ok(limits)
    }

    async fn sign_out(&self, id: AccountId) -> Result<(), ProviderError> {
        let home = self.home(id)?;
        let mut talk = self.talk(&self.runner, &home).await?;
        talk.call::<Value>("account/logout", Value::Null).await?;
        talk.session.finish().await;
        remove_file(&home.join(PLAIN_TEXT))
    }
}

impl<P: ProfileStore + Send + Sync> ProviderAdapter for Codex<P> {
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
        Box::pin(
            async move { measurements(self.read(account.id).await?, account.id, self.clock.now()) },
        )
    }

    fn revoke<'a>(&'a self, account: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(self.sign_out(account.id))
    }
}

/// A conversation in JSON lines.
struct Talk {
    session: Session,
    last: u64,
}

impl Talk {
    async fn send(&mut self, message: &Value) -> Result<(), ProviderError> {
        self.session
            .send_line(&message.to_string())
            .await
            .map_err(|e| run_error(&e))
    }

    async fn receive(&mut self) -> Result<Value, ProviderError> {
        let line = self.session.read_line().await.map_err(|e| run_error(&e))?;
        serde_json::from_slice(&line).map_err(|_| SyncErrorKind::UnexpectedFormat.into())
    }

    /// Sends a request and returns its answer. Other messages are not for this app.
    async fn call<T: DeserializeOwned>(
        &mut self,
        method: &'static str,
        params: Value,
    ) -> Result<T, ProviderError> {
        self.last += 1;
        let mut request = json!({ "id": self.last, "method": method });
        if !params.is_null() {
            request["params"] = params;
        }
        self.send(&request).await?;
        loop {
            let mut message = self.receive().await?;
            if message.get("method").is_some() || message["id"] != self.last {
                continue;
            }
            if let Some(error) = message.get("error") {
                return Err(rpc_error(error).into());
            }
            return parse(message["result"].take());
        }
    }

    async fn account(&mut self) -> Result<AccountAnswer, ProviderError> {
        self.call("account/read", json!({ "refreshToken": false }))
            .await
    }

    async fn notification<T: DeserializeOwned>(
        &mut self,
        method: &'static str,
    ) -> Result<T, ProviderError> {
        loop {
            let mut message = self.receive().await?;
            if message["method"] == method {
                return parse(message["params"].take());
            }
        }
    }
}

fn identity(user_id: Option<String>, account: AccountInfo) -> Option<Identity> {
    user_id.or(account.email).map(Identity::new)
}

fn parse<T: DeserializeOwned>(value: Value) -> Result<T, ProviderError> {
    serde_json::from_value(value).map_err(|_| SyncErrorKind::UnexpectedFormat.into())
}

fn run_error(error: &RunError) -> ProviderError {
    match error {
        RunError::Start(_) => SyncErrorKind::CliMissing,
        RunError::Timeout => SyncErrorKind::Timeout,
        RunError::TooMuchOutput => SyncErrorKind::UnexpectedFormat,
        RunError::Closed => SyncErrorKind::Upstream,
    }
    .into()
}

/// The meaning of these errors is not documented. The texts were seen with 0.175.0 on 2026-12-22, except the
/// HTTP codes. Any other text only means that the provider failed.
fn rpc_error(error: &Value) -> SyncErrorKind {
    let text = error["message"].as_str().unwrap_or_default();
    let has = |part| text.contains(part);
    match error["code"].as_i64() {
        Some(-32600) if has("authentication required") => SyncErrorKind::AuthExpired,
        // The method or its shape is not known to this version.
        Some(-32602..=-32600) => SyncErrorKind::CliOutdated,
        _ if has("error sending request") => SyncErrorKind::Offline,
        _ if has("401 Unauthorized") => SyncErrorKind::AuthExpired,
        _ if has("429 Too Many Requests") => SyncErrorKind::RateLimited,
        _ => SyncErrorKind::Upstream,
    }
}

/// Finds the native program that npm installs. Its `.cmd` and `.ps1` wrappers would need a shell.
fn installed() -> Result<Program, UntrustedProgram> {
    let data = env::var_os("APPDATA").ok_or(UntrustedProgram::Missing)?;
    let package = Path::new(&data).join(r"npm\node_modules\@openai\codex");
    let program = package
        .join(r"node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe");
    Program::verify(&program, &[package])
}

fn is_sign_in_page(address: &str) -> bool {
    Url::parse(address).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some_and(|h| SIGN_IN_HOSTS.contains(&h))
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn exists(path: &Path) -> Result<bool, ProviderError> {
    path.try_exists()
        .map_err(|_| SyncErrorKind::Internal.into())
}

fn remove_file(path: &Path) -> Result<(), ProviderError> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => {
            Err(SyncErrorKind::Internal.into())
        }
        _ => Ok(()),
    }
}

fn measurements(
    mut limits: RateLimits,
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, ProviderError> {
    let main = limits.by_id.as_mut().and_then(|all| all.remove(MAIN_LIMIT));
    let main = main.unwrap_or(limits.single);
    let mut windows: Vec<Window> = [main.primary, main.secondary]
        .into_iter()
        .flatten()
        .collect();
    if windows.is_empty() {
        return Err(SyncErrorKind::NotEntitled.into());
    }
    // The provider decides whether the account can be used. Its percentages are rounded, so the fullest limit
    // is the one that was used up.
    if limits.allowed == Some(false)
        && let Some(fullest) = windows.iter_mut().max_by_key(|w| w.used_percent)
    {
        fullest.used_percent = fullest.used_percent.max(100);
    }
    // By length, because the provider does not promise an order.
    windows.sort_by_key(|w| w.minutes.unwrap_or(i64::MAX));
    windows
        .iter()
        .enumerate()
        .map(|(place, window)| measurement(place, window, account, now))
        .collect::<Result<_, _>>()
        .map_err(|_| SyncErrorKind::UnexpectedFormat.into())
}

fn measurement(
    place: usize,
    window: &Window,
    account: AccountId,
    now: UtcDateTime,
) -> Result<QuotaMeasurement, DomainError> {
    let minutes = window.minutes.filter(|m| *m > 0);
    let kind = match minutes {
        Some(WEEK) => WindowKind::Weekly,
        Some(m) => {
            u32::try_from(m).map_or(WindowKind::Other, |minutes| WindowKind::Rolling { minutes })
        }
        None => WindowKind::Other,
    };
    let key = minutes.map_or_else(|| format!("codex/other-{place}"), |m| format!("codex/{m}"));
    let used = Amount::from_f64(f64::from(window.used_percent.min(100)))?;
    let reading = Reading::new(
        Unit::Percent,
        Amounts {
            used: Some(used),
            ..Amounts::default()
        },
    )?;
    QuotaMeasurement::new(
        account,
        QuotaWindow {
            key: WindowKey::new(key)?,
            kind,
            scope: Scope::Product,
            unit: Unit::Percent,
            pool: None,
        },
        Known::Known(reading),
        reset(window, minutes, now),
        SourceClass::Official,
        Validity::new(now, now.saturating_add(STALE_AFTER))?,
    )
}

fn reset(window: &Window, minutes: Option<i64>, now: UtcDateTime) -> Known<Reset> {
    let Some(seconds) = window.resets_at else {
        return Known::Unknown(UnknownReason::NotReported);
    };
    let Ok(at) = UtcDateTime::from_unix_timestamp(seconds) else {
        return Known::Unknown(UnknownReason::ParseFailed);
    };
    // Nothing used and a whole window ahead: it moves with the clock until the first use.
    let whole = minutes.is_some_and(|m| at - now >= Duration::minutes(m.saturating_sub(1)));
    if window.used_percent == 0 && whole {
        return Known::Unknown(UnknownReason::WindowNotStarted);
    }
    Known::Known(Reset {
        at,
        precision: ResetPrecision::Exact,
    })
}

#[cfg(test)]
mod tests {
    use time::macros::utc_datetime;

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);

    fn read(body: &str) -> Result<Vec<QuotaMeasurement>, SyncErrorKind> {
        parse(serde_json::from_str(body).unwrap())
            .and_then(|limits| measurements(limits, AccountId::new(uuid::Uuid::nil()), NOW))
            .map_err(|e| e.kind)
    }

    fn used(m: &QuotaMeasurement) -> i64 {
        let reading = m.last_reading().known().unwrap();
        reading.amounts().used.unwrap().micros() / 1_000_000
    }

    fn summary(list: &[QuotaMeasurement]) -> Vec<(&str, WindowKind, i64)> {
        list.iter()
            .map(|m| (m.window().key.as_str(), m.window().kind, used(m)))
            .collect()
    }

    #[test]
    fn windows_are_classified_by_their_length_and_never_by_their_place() {
        let list = read(include_str!("../fixtures/codex/swapped.json")).unwrap();
        assert_eq!(
            summary(&list),
            [
                ("codex/300", WindowKind::Rolling { minutes: 300 }, 40),
                ("codex/10080", WindowKind::Weekly, 25),
            ]
        );
        assert_eq!(
            list[0].reset().known().unwrap().at,
            utc_datetime!(2026-12-22 14:00)
        );
        assert!(list.iter().all(|m| m.source() == SourceClass::Official));
    }

    #[test]
    fn the_provider_decides_when_the_account_is_used_up() {
        let list = read(include_str!("../fixtures/codex/not-allowed.json")).unwrap();
        assert!(!list[0].last_reading().known().unwrap().is_exhausted());
        assert!(list[1].last_reading().known().unwrap().is_exhausted());
    }

    #[test]
    fn missing_facts_are_unknown() {
        let list =
            read(r#"{"rateLimits":{"primary":{"usedPercent":3},"secondary":{"usedPercent":130}}}"#)
                .unwrap();
        assert_eq!(
            summary(&list),
            [
                ("codex/other-0", WindowKind::Other, 3),
                ("codex/other-1", WindowKind::Other, 100),
            ]
        );
        let reasons: Vec<_> = list.iter().map(|m| m.reset().unknown_reason()).collect();
        assert_eq!(reasons, [Some(UnknownReason::NotReported); 2]);
    }

    #[test]
    fn an_unused_window_has_no_countdown() {
        let body = |used, ahead: i64| {
            let at = NOW.unix_timestamp() + ahead;
            let body = format!(
                r#"{{"rateLimits":{{"primary":{{"usedPercent":{used},"windowDurationMins":300,"resetsAt":{at}}}}}}}"#
            );
            read(&body).unwrap()[0].reset().unknown_reason()
        };
        assert_eq!(body(0, 300 * 60), Some(UnknownReason::WindowNotStarted));
        // Used so little that it rounds to zero, but the time already runs.
        assert_eq!(body(0, 200 * 60), None);
        assert_eq!(body(1, 300 * 60), None);
    }

    #[test]
    fn a_changed_contract_is_an_error() {
        for body in [
            "{}",
            "[]",
            r#"{"rateLimits":null}"#,
            r#"{"rateLimits":{"primary":{}}}"#,
            r#"{"rateLimits":{"primary":{"usedPercent":"3"}}}"#,
            r#"{"rateLimits":{"primary":{"usedPercent":-3}}}"#,
        ] {
            assert_eq!(
                read(body).unwrap_err(),
                SyncErrorKind::UnexpectedFormat,
                "{body}"
            );
        }
        let none = read(r#"{"rateLimits":{"primary":null,"secondary":null}}"#);
        assert_eq!(none.unwrap_err(), SyncErrorKind::NotEntitled);
    }

    #[test]
    fn only_known_sign_in_pages_are_opened() {
        for good in [
            "https://auth.openai.com/oauth/authorize?state=x",
            "https://chatgpt.com/x",
        ] {
            assert!(is_sign_in_page(good), "{good}");
        }
        for bad in [
            "http://auth.openai.com/",
            "https://auth.openai.com.evil.example/",
            "https://auth.openai.com@evil.example/",
            "https://user@auth.openai.com/",
            "https://auth.openai.com:8443/",
            "https://evil.example/?https://auth.openai.com/",
            "file:///C:/Windows/System32/calc.exe",
            "auth.openai.com",
            "",
        ] {
            assert!(!is_sign_in_page(bad), "{bad}");
        }
    }
}
