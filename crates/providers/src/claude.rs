//! `Claude` through the status line of Claude Code (ADR-0004). Contract:
//! <https://code.claude.com/docs/en/statusline>, read on 2026-12-22.
//!
//! Claude Code gives the usage to a small program of this app, `statusline-bridge`, which leaves it in a file.
//! This module reads that file, and puts the program into the settings of Claude Code or takes it out.

use std::{
    env, fs, io,
    path::{Path, PathBuf},
    sync::Arc,
    time::SystemTime,
};

use app_core::{
    Account, BoxFuture, Clock, ProviderAdapter, ProviderError, SyncErrorKind, Transport,
};
use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use time::{Duration, UtcDateTime};

use crate::claude_settings::Settings;

/// Identifier of `Claude`.
pub const CLAUDE: &str = "anthropic-claude";
const STALE_AFTER: Duration = Duration::minutes(30);
/// Clock differences up to this size are normal.
const TOLERANCE: Duration = Duration::minutes(5);
const MAX_USAGE: u64 = 64 * 1024;

const PROGRAM: &str = "statusline-bridge.exe";
const USAGE: &str = "usage.json";
const BINDING: &str = "binding.json";
/// Next to the settings and not in the data of this app: it can hold keys of the user, as the settings can.
const BACKUP: &str = "settings.json.argos-backup";

/// Adapter of `Claude`. There is one account, the one of Claude Code on this computer.
pub struct Claude {
    id: ProviderId,
    /// Directory of this app where the program works.
    dir: PathBuf,
    /// The program as it was installed with the app.
    source: PathBuf,
    /// Directory of the settings of Claude Code.
    config: Option<PathBuf>,
    clock: Arc<dyn Clock>,
}

/// Why the status line could not be changed. Nothing was changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum StatusLineError {
    /// Claude Code was never used on this computer.
    #[error("Claude Code was not found")]
    Missing,
    /// The settings turn every status line off.
    #[error("the settings turn the status line off")]
    TurnedOff,
    /// The settings are not a JSON object, or they cannot be read or written.
    #[error("the settings cannot be changed")]
    Settings,
    /// The program could not be put in its place.
    #[error("the status line program could not be installed")]
    Program,
}

/// What connecting changes, to show it before.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StatusLineChange {
    /// The settings file.
    pub file: PathBuf,
    /// The current status line of the user, which stays visible.
    pub before: Option<String>,
    /// The new value.
    pub after: String,
}

/// What is needed to undo the change. `statusline-bridge` reads `command`.
#[derive(Serialize, Deserialize)]
struct Binding {
    command: Option<String>,
    settings: PathBuf,
    /// The text of the previous value.
    before: Option<String>,
    after: String,
    /// There was no settings file.
    created: bool,
}

#[derive(Deserialize)]
struct Usage {
    v: u8,
    five_hour: Option<Window>,
    seven_day: Option<Window>,
}

#[derive(Deserialize)]
struct Window {
    used_percentage: f64,
    resets_at: Option<i64>,
    observed_at: i64,
}

impl Claude {
    /// Creates the adapter. `data` is the directory of this app and `source` the program that came with it.
    ///
    /// # Errors
    /// Fails only if a constant of this module is wrong.
    pub fn new(data: &Path, source: PathBuf, clock: Arc<dyn Clock>) -> Result<Self, ProviderError> {
        let home = || Some(PathBuf::from(env::var_os("USERPROFILE")?).join(".claude"));
        let config = env::var_os("CLAUDE_CONFIG_DIR")
            .filter(|dir| !dir.is_empty())
            .map(PathBuf::from);
        Self::with_config(data, source, config.or_else(home), clock)
    }

    fn with_config(
        data: &Path,
        source: PathBuf,
        config: Option<PathBuf>,
        clock: Arc<dyn Clock>,
    ) -> Result<Self, ProviderError> {
        Ok(Self {
            id: ProviderId::new(CLAUDE).map_err(|_| SyncErrorKind::Internal)?,
            dir: data.join("bridge"),
            source,
            config: config.filter(|dir| dir.is_absolute()),
            clock,
        })
    }

    /// What [`Self::connect`] would change.
    ///
    /// # Errors
    /// Fails when it could not be changed.
    pub fn preview(&self) -> Result<StatusLineChange, StatusLineError> {
        self.plan().map(|(change, _)| change)
    }

    /// Puts the program into the settings of Claude Code.
    ///
    /// # Errors
    /// Fails when the settings are not understood or cannot be written.
    pub fn connect(&self) -> Result<(), StatusLineError> {
        let (change, text) = self.plan()?;
        self.install()?;
        let settings = text.as_deref().unwrap_or("{}");
        let parsed = Settings::parse(settings).ok_or(StatusLineError::Settings)?;
        let binding = Binding {
            command: parsed.status_line().and_then(command_of),
            settings: change.file.clone(),
            before: parsed.status_line().map(str::to_owned),
            after: change.after.clone(),
            created: text.is_none(),
        };
        // First what undoes the change, and then the change.
        let failed = |_| StatusLineError::Settings;
        let binding = serde_json::to_vec(&binding).map_err(|_| StatusLineError::Settings)?;
        if let Some(text) = &text {
            write(&backup_of(&change.file), text.as_bytes()).map_err(failed)?;
        }
        write(&self.dir.join(BINDING), &binding).map_err(failed)?;
        let new = parsed.with_status_line(&change.after);
        let written = write(&change.file, new.as_bytes()).and_then(|()| fs::read(&change.file));
        if written.is_ok_and(|bytes| bytes == new.as_bytes()) {
            return Ok(());
        }
        let _ = self.disconnect();
        Err(StatusLineError::Settings)
    }

    /// Takes the program out of the settings of Claude Code and deletes its files. A status line that the
    /// user changed meanwhile stays.
    ///
    /// # Errors
    /// Fails when the settings cannot be changed.
    pub fn disconnect(&self) -> Result<(), StatusLineError> {
        let failed = |_: io::Error| StatusLineError::Settings;
        if let Some(bytes) = read(&self.dir.join(BINDING)).map_err(failed)? {
            let binding: Binding =
                serde_json::from_slice(&bytes).map_err(|_| StatusLineError::Settings)?;
            restore(&binding)?;
        }
        for name in [BINDING, USAGE] {
            remove(&self.dir.join(name)).map_err(failed)?;
        }
        // A session that is still open can be running it.
        let _ = remove(&self.dir.join(PROGRAM));
        Ok(())
    }

    /// Whether Claude Code still runs the program. The user can change its settings at any time.
    #[must_use]
    pub fn is_connected(&self) -> bool {
        let connected = || {
            let binding = read(&self.dir.join(BINDING)).ok()??;
            let binding: Binding = serde_json::from_slice(&binding).ok()?;
            let text = String::from_utf8(read(&binding.settings).ok()??).ok()?;
            let settings = Settings::parse(&text)?;
            Some(same(settings.status_line()?, &binding.after))
        };
        connected().unwrap_or(false)
    }

    /// Replaces the installed program after an update of the app. Without an account it does nothing.
    pub fn refresh(&self) {
        if self.dir.join(BINDING).exists() {
            // The old one still works, so this is tried again the next time.
            let _ = self.install();
        }
    }

    /// When Claude Code last gave a value. It changes with each new one.
    #[must_use]
    pub fn last_change(&self) -> Option<SystemTime> {
        fs::metadata(self.dir.join(USAGE)).ok()?.modified().ok()
    }

    fn plan(&self) -> Result<(StatusLineChange, Option<String>), StatusLineError> {
        let config = self.config.as_ref().ok_or(StatusLineError::Missing)?;
        if !config.is_dir() {
            return Err(StatusLineError::Missing);
        }
        let file = config.join("settings.json");
        // The real file: replacing a link would separate it from the settings of the user.
        let file = file.canonicalize().unwrap_or(file);
        let text = read(&file)
            .ok()
            .and_then(|bytes| bytes.map(String::from_utf8).transpose().ok())
            .ok_or(StatusLineError::Settings)?;
        let settings = Settings::parse(text.as_deref().unwrap_or("{}"));
        let settings = settings.ok_or(StatusLineError::Settings)?;
        if settings.get("disableAllHooks") == Some("true") {
            return Err(StatusLineError::TurnedOff);
        }
        let command = command(&self.dir.join(PROGRAM)).ok_or(StatusLineError::Program)?;
        let before = settings.status_line();
        if before.is_some_and(|value| value.contains(PROGRAM)) {
            // Another copy of this app is connected. Chaining both would hide what belongs to the user.
            return Err(StatusLineError::Settings);
        }
        // Other options, such as the padding, stay.
        let mut value = before
            .and_then(|text| serde_json::from_str::<Value>(text).ok())
            .filter(Value::is_object)
            .unwrap_or_else(|| json!({}));
        value["type"] = "command".into();
        value["command"] = command.into();
        let change = StatusLineChange {
            before: before.and_then(command_of),
            after: value.to_string(),
            file,
        };
        Ok((change, text))
    }

    fn install(&self) -> Result<(), StatusLineError> {
        let program = self.dir.join(PROGRAM);
        let copy = || {
            let new = fs::read(&self.source)?;
            if fs::read(&program).is_ok_and(|old| old == new) {
                return Ok(());
            }
            fs::create_dir_all(&self.dir)?;
            // A running program cannot be replaced, but it can be renamed.
            let old = self.dir.join("statusline-bridge.old");
            let _ = fs::remove_file(&old);
            let _ = fs::rename(&program, &old);
            fs::write(&program, new)
        };
        copy().map_err(|_: io::Error| StatusLineError::Program)
    }

    fn read(&self, account: AccountId) -> Result<Vec<QuotaMeasurement>, ProviderError> {
        let file = self.dir.join(USAGE);
        let size = fs::metadata(&file).map_or(0, |meta| meta.len());
        if size > MAX_USAGE {
            return Err(SyncErrorKind::UnexpectedFormat.into());
        }
        let bytes = read(&file).map_err(|_| SyncErrorKind::Internal)?;
        // Claude Code has not answered since the account was added.
        let Some(bytes) = bytes else {
            return Ok(Vec::new());
        };
        measurements(&bytes, account, self.clock.now())
    }
}

impl ProviderAdapter for Claude {
    fn provider_id(&self) -> &ProviderId {
        &self.id
    }

    fn transport(&self) -> Transport {
        Transport::Push
    }

    fn fetch<'a>(
        &'a self,
        account: &'a Account,
    ) -> BoxFuture<'a, Result<Vec<QuotaMeasurement>, ProviderError>> {
        Box::pin(async move { self.read(account.id) })
    }

    fn revoke<'a>(&'a self, _: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(async move {
            self.disconnect()
                .map_err(|_| SyncErrorKind::Internal.into())
        })
    }
}

/// Puts the previous status line back, if the current one is still of this app.
fn restore(binding: &Binding) -> Result<(), StatusLineError> {
    let failed = |_: io::Error| StatusLineError::Settings;
    let backup_file = backup_of(&binding.settings);
    let Some(bytes) = read(&binding.settings).map_err(failed)? else {
        return remove(&backup_file).map_err(failed);
    };
    let text = String::from_utf8(bytes).map_err(|_| StatusLineError::Settings)?;
    let current = Settings::parse(&text).ok_or(StatusLineError::Settings)?;
    if current
        .status_line()
        .is_some_and(|value| same(value, &binding.after))
    {
        let backup = read(&backup_file).map_err(failed)?;
        let untouched = backup.filter(|bytes| {
            std::str::from_utf8(bytes)
                .ok()
                .and_then(Settings::parse)
                .is_some_and(|old| old.with_status_line(&binding.after) == text)
        });
        let created = binding.created
            && Settings::parse("{}")
                .is_some_and(|new| new.with_status_line(&binding.after) == text);
        if created {
            fs::remove_file(&binding.settings).map_err(failed)?;
        } else {
            let new = untouched.unwrap_or_else(|| {
                match &binding.before {
                    Some(before) => current.with_status_line(before),
                    None => current.without_status_line(),
                }
                .into_bytes()
            });
            write(&binding.settings, &new).map_err(failed)?;
        }
    }
    remove(&backup_file).map_err(failed)
}

/// Claude Code may write its settings again with another layout.
fn same(a: &str, b: &str) -> bool {
    let value = |text| serde_json::from_str::<Value>(text).ok();
    value(a).is_some() && value(a) == value(b)
}

fn command_of(status_line: &str) -> Option<String> {
    let value: Value = serde_json::from_str(status_line).ok()?;
    Some(value.get("command")?.as_str()?.to_owned())
}

/// Claude Code uses Git Bash when it is installed, and otherwise `PowerShell`, so it must work in both.
fn command(program: &Path) -> Option<String> {
    let path = program.to_str()?.replace('\\', "/");
    if path
        .chars()
        .all(|c| c.is_alphanumeric() || "/:._-".contains(c))
    {
        return Some(path);
    }
    if path.chars().any(|c| "$`\"!".contains(c) || c.is_control()) {
        return None;
    }
    let path = path.replace('\'', "''");
    Some(format!("powershell -NoProfile -Command \"& '{path}'\""))
}

fn backup_of(settings: &Path) -> PathBuf {
    settings.with_file_name(BACKUP)
}

/// `None` when there is no file.
fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Replaces a file at once, so that nobody reads half of it.
fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".argos-tmp");
    let temporary = PathBuf::from(temporary);
    let result = fs::write(&temporary, bytes).and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

fn measurements(
    bytes: &[u8],
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, ProviderError> {
    let usage: Usage =
        serde_json::from_slice(bytes).map_err(|_| SyncErrorKind::UnexpectedFormat)?;
    if usage.v != 1 {
        return Err(SyncErrorKind::UnexpectedFormat.into());
    }
    [
        (300, WindowKind::Rolling { minutes: 300 }, usage.five_hour),
        (10080, WindowKind::Weekly, usage.seven_day),
    ]
    .into_iter()
    .filter_map(|(minutes, kind, window)| Some((minutes, kind, window?)))
    .map(|(minutes, kind, window)| measurement(minutes, kind, &window, account, now))
    .collect::<Result<_, _>>()
    .map_err(|_| SyncErrorKind::UnexpectedFormat.into())
}

fn measurement(
    minutes: i64,
    kind: WindowKind,
    window: &Window,
    account: AccountId,
    now: UtcDateTime,
) -> Result<QuotaMeasurement, DomainError> {
    let time = |seconds| {
        UtcDateTime::from_unix_timestamp(seconds).map_err(|_| DomainError::InvalidValidity)
    };
    let observed = time(window.observed_at)?;
    let resets = window.resets_at.map(time).transpose()?;
    // Another program could have written the file, and a value from the future would never look old.
    let too_far = resets.is_some_and(|at| at > observed + Duration::minutes(minutes) + TOLERANCE);
    if observed > now + TOLERANCE || too_far {
        return Err(DomainError::InvalidValidity);
    }
    let reading = Reading::new(
        Unit::Percent,
        Amounts {
            used: Some(Amount::from_f64(window.used_percentage)?),
            ..Amounts::default()
        },
    )?;
    QuotaMeasurement::new(
        account,
        QuotaWindow {
            key: WindowKey::new(format!("claude/{minutes}"))?,
            kind,
            scope: Scope::Product,
            unit: Unit::Percent,
            pool: None,
        },
        Known::Known(reading),
        resets.map_or(Known::Unknown(UnknownReason::NotReported), |at| {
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
    use tempfile::TempDir;
    use time::macros::utc_datetime;

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2025-02-01 12:00);

    struct FixedClock;

    impl Clock for FixedClock {
        fn now(&self) -> UtcDateTime {
            NOW
        }
    }

    struct Fixture {
        dir: TempDir,
        claude: Claude,
    }

    fn fixture(settings: Option<&str>) -> Fixture {
        let dir = TempDir::new().unwrap();
        let config = dir.path().join("config");
        fs::create_dir(&config).unwrap();
        if let Some(settings) = settings {
            fs::write(config.join("settings.json"), settings).unwrap();
        }
        let source = dir.path().join("source.exe");
        fs::write(&source, "program").unwrap();
        let claude =
            Claude::with_config(dir.path(), source, Some(config), Arc::new(FixedClock)).unwrap();
        Fixture { dir, claude }
    }

    impl Fixture {
        fn settings(&self) -> Option<String> {
            fs::read_to_string(self.dir.path().join("config/settings.json")).ok()
        }

        fn change(&self, edit: impl Fn(String) -> String) {
            let text = edit(self.settings().unwrap());
            fs::write(self.dir.path().join("config/settings.json"), text).unwrap();
        }

        fn clean(&self) -> bool {
            let count = |dir| fs::read_dir(self.dir.path().join(dir)).unwrap().count();
            count("config") == usize::from(self.settings().is_some())
                && !self.dir.path().join("bridge").join(BINDING).exists()
        }
    }

    #[test]
    fn disconnecting_restores_the_file_byte_for_byte() {
        for settings in [
            None,
            Some("{}"),
            Some(" { } \r\n"),
            Some("{\r\n    \"theme\" : \"dark\"\r\n}"),
            Some(
                r#"{"statusLine":{ "command":"echo \"$x\"", "type":"command","padding":0},"a":1}"#,
            ),
        ] {
            let f = fixture(settings);
            let change = f.claude.preview().unwrap();
            assert_eq!(
                f.settings().as_deref(),
                settings,
                "a preview changes nothing"
            );
            assert!(!f.claude.is_connected());
            f.claude.connect().unwrap();
            assert!(f.claude.is_connected());
            let text = f.settings().unwrap();
            let value: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(value["statusLine"].to_string(), change.after);
            assert!(f.dir.path().join("bridge").join(PROGRAM).exists());
            f.claude.disconnect().unwrap();
            assert_eq!(f.settings().as_deref(), settings);
            assert!(f.clean());
            assert!(!f.claude.is_connected());
            // Also when there is nothing to do.
            f.claude.disconnect().unwrap();
        }
    }

    #[test]
    fn the_previous_status_line_and_its_options_stay() {
        let f = fixture(Some(
            r#"{"statusLine":{"type":"command","command":"mine","padding":2}}"#,
        ));
        assert_eq!(f.claude.preview().unwrap().before.as_deref(), Some("mine"));
        f.claude.connect().unwrap();
        let value: Value = serde_json::from_str(&f.settings().unwrap()).unwrap();
        assert_eq!(value["statusLine"]["padding"], 2);
        let binding = fs::read(f.dir.path().join("bridge").join(BINDING)).unwrap();
        let binding: Value = serde_json::from_slice(&binding).unwrap();
        assert_eq!(binding["command"], "mine");
        // A second connection would lose it.
        assert_eq!(f.claude.connect(), Err(StatusLineError::Settings));
    }

    #[test]
    fn what_the_user_changed_meanwhile_stays() {
        // Another setting.
        let f = fixture(Some("{\n  \"a\": 1\n}"));
        f.claude.connect().unwrap();
        f.change(|text| text.replace("\"a\": 1", "\"a\": 2"));
        f.claude.disconnect().unwrap();
        assert_eq!(f.settings().as_deref(), Some("{\n  \"a\": 2\n}"));
        // The status line itself.
        f.claude.connect().unwrap();
        let mine = r#"{"statusLine":{"type":"command","command":"new"}}"#;
        f.change(|_| mine.into());
        f.claude.disconnect().unwrap();
        assert_eq!(f.settings().as_deref(), Some(mine));
        assert!(f.clean());
        // A file that is not understood is not touched, and the account can be deleted later.
        let g = fixture(Some("{}"));
        g.claude.connect().unwrap();
        g.change(|text| format!("{text}broken"));
        assert_eq!(g.claude.disconnect(), Err(StatusLineError::Settings));
        assert!(g.settings().unwrap().ends_with("broken"));
        g.change(|text| text.replace("broken", ""));
        g.claude.disconnect().unwrap();
        assert_eq!(g.settings().as_deref(), Some("{}"));
    }

    #[test]
    fn it_refuses_what_it_cannot_change_safely() {
        let refused = |settings| fixture(Some(settings)).claude.connect().unwrap_err();
        assert_eq!(refused("// mine\n{}"), StatusLineError::Settings);
        assert_eq!(
            refused(r#"{"disableAllHooks":true}"#),
            StatusLineError::TurnedOff
        );
        let mut f = fixture(Some("{}"));
        f.claude.source = f.dir.path().join("none.exe");
        assert_eq!(f.claude.connect(), Err(StatusLineError::Program));
        assert_eq!(f.settings().as_deref(), Some("{}"));
        f.claude.config = Some(f.dir.path().join("none"));
        assert_eq!(f.claude.connect(), Err(StatusLineError::Missing));
    }

    #[test]
    fn the_command_works_in_both_shells() {
        let command = |path| command(Path::new(path));
        assert_eq!(command(r"C:\a\ñ\x.exe").as_deref(), Some("C:/a/ñ/x.exe"));
        assert_eq!(
            command(r"C:\a b\o'x.exe").as_deref(),
            Some("powershell -NoProfile -Command \"& 'C:/a b/o''x.exe'\"")
        );
        assert_eq!(command(r"C:\a $b\x.exe"), None);
    }

    #[test]
    fn an_update_replaces_the_program_only_for_a_connected_account() {
        let f = fixture(Some("{}"));
        let program = f.dir.path().join("bridge").join(PROGRAM);
        f.claude.refresh();
        assert!(!program.exists());
        f.claude.connect().unwrap();
        fs::write(&f.claude.source, "newer").unwrap();
        f.claude.refresh();
        assert_eq!(fs::read_to_string(&program).unwrap(), "newer");
    }

    fn read(text: &str) -> Result<Vec<QuotaMeasurement>, SyncErrorKind> {
        measurements(text.as_bytes(), AccountId::new(uuid::Uuid::nil()), NOW).map_err(|e| e.kind)
    }

    #[test]
    fn values_keep_the_time_at_which_claude_code_gave_them() {
        let list = read(include_str!("../fixtures/claude/usage.json")).unwrap();
        let kinds: Vec<_> = list.iter().map(|m| m.window().kind).collect();
        assert_eq!(
            kinds,
            [WindowKind::Rolling { minutes: 300 }, WindowKind::Weekly]
        );
        let used = list[0].last_reading().known().unwrap().amounts().used;
        assert_eq!(used, Amount::from_f64(23.5).ok());
        assert_eq!(
            list[0].validity().observed_at().unix_timestamp(),
            1_738_410_000
        );
        assert_eq!(
            list[1].reset().known().unwrap().at.unix_timestamp(),
            1_738_857_600
        );
    }

    #[test]
    fn a_strange_file_is_an_error() {
        let window = |used: f64, resets: i64, observed: i64| {
            format!(
                r#"{{"v":1,"five_hour":{{"used_percentage":{used},"resets_at":{resets},"observed_at":{observed}}}}}"#
            )
        };
        let now = NOW.unix_timestamp();
        assert_eq!(read(&window(1.0, now + 60, now)).unwrap().len(), 1);
        for text in [
            String::new(),
            r#"{"v":2}"#.into(),
            window(101.0, now + 60, now),
            window(1.0, now + 60, now + 3600),
            window(1.0, now + 6 * 3600, now),
            window(1.0, i64::MAX, now),
        ] {
            assert_eq!(read(&text), Err(SyncErrorKind::UnexpectedFormat), "{text}");
        }
    }
}
