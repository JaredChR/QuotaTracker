//! IPC commands about accounts. A key goes from the Windows prompt to the credential store and never
//! through here to the webview.

use app_core::{
    Account, AccountChanges, AccountError, AccountRepository, DeletionError, DeletionStep,
    InvalidManual, ManualEntry, ManualWindow, NewAccount, ProfileStore, ProviderError,
    QuotaRepository, Refusal, Revocation, Secret, StoreError, SyncErrorKind, SyncOutcome, Trigger,
    manual_measurements,
};
use core_domain::{AccountId, Alias, ProviderId};
use providers::{ANTIGRAVITY, CLAUDE, CODEX, COPILOT, OPENCODE_GO, SignInError, StatusLineError};
use secrets::{PromptError, PromptText, ask_for_secret};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State, WebviewWindow};
use time::UtcDateTime;

use crate::{
    ipc::{CommandError, current_preferences, locale},
    overview::{self, MANUAL_PROVIDERS, Overview},
    shell::DASHBOARD,
    state::{Core, Storage, announce, identity_salt, is_paused, set_paused},
    texts,
};

/// The interface shows no colour for each account. The column stays for a later design.
const NO_COLOR: &str = "none";
/// Owner of an account that belongs to a tool of this computer and not to a known person.
const THIS_COMPUTER: &str = "this computer";

/// A limit that the user can type.
#[derive(Debug, Clone, Copy, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ManualLimit {
    FiveHours,
    Weekly,
    Monthly,
}

/// One value that the user typed.
#[derive(Debug, Clone, Copy, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ManualValue {
    limit: ManualLimit,
    percent_left: u8,
    /// Unix milliseconds.
    #[cfg_attr(test, ts(type = "number | null"))]
    resets_at: Option<i64>,
}

/// What the user has to type on the page that the browser shows.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct SignInCode {
    page: String,
    code: String,
}

/// What connecting Claude changes in the settings of Claude Code.
#[derive(Debug, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct StatusLineView {
    file: String,
    /// The current command of the user, which keeps working.
    before: Option<String>,
    after: String,
}

/// How a sync that the user asked for ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SyncResult {
    Updated,
    /// The account shows the cause.
    Failed,
    /// The last sync was a moment ago.
    TooSoon,
    /// The provider asked to wait.
    RateLimited,
    /// Paused, deleted or stopped.
    Skipped,
}

impl From<SyncOutcome> for SyncResult {
    fn from(outcome: SyncOutcome) -> Self {
        match outcome {
            SyncOutcome::Updated => Self::Updated,
            SyncOutcome::Failed(_) => Self::Failed,
            SyncOutcome::Refused(Refusal::TooSoon) => Self::TooSoon,
            SyncOutcome::Refused(Refusal::RateLimited(_)) => Self::RateLimited,
            SyncOutcome::Refused(_) | SyncOutcome::Stopped => Self::Skipped,
        }
    }
}

impl From<StoreError> for CommandError {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::NotFound => Self::NotFound,
            StoreError::Duplicate => Self::Duplicate,
            StoreError::InvalidData | StoreError::Unavailable => Self::Storage,
        }
    }
}

impl From<AccountError> for CommandError {
    fn from(error: AccountError) -> Self {
        match error {
            AccountError::Store(error) => error.into(),
            AccountError::Secret(_) => Self::Credentials,
            AccountError::Profile(_) => Self::Storage,
            AccountError::CredentialInUse => Self::KeyInUse,
            AccountError::OtherIdentity => Self::OtherAccount,
            AccountError::NoCredential => Self::NotFound,
        }
    }
}

impl From<ProviderError> for CommandError {
    fn from(error: ProviderError) -> Self {
        match error.kind {
            SyncErrorKind::AuthExpired => Self::KeyRejected,
            SyncErrorKind::NotEntitled => Self::NotEntitled,
            SyncErrorKind::Offline | SyncErrorKind::Timeout => Self::Offline,
            SyncErrorKind::CliMissing => Self::CliMissing,
            SyncErrorKind::CliOutdated => Self::CliOutdated,
            _ => Self::Provider,
        }
    }
}

impl From<SignInError> for CommandError {
    fn from(error: SignInError) -> Self {
        match error {
            SignInError::Provider(error) => match error.kind {
                SyncErrorKind::CliMissing | SyncErrorKind::CliOutdated | SyncErrorKind::Offline => {
                    error.into()
                }
                _ => Self::SignInFailed,
            },
            SignInError::PlainText => Self::Unprotected,
            SignInError::UnknownAddress | SignInError::Browser | SignInError::NotCompleted => {
                Self::SignInFailed
            }
        }
    }
}

impl From<StatusLineError> for CommandError {
    fn from(error: StatusLineError) -> Self {
        match error {
            StatusLineError::Missing => Self::CliMissing,
            StatusLineError::TurnedOff => Self::StatusLineOff,
            StatusLineError::Settings | StatusLineError::Program => Self::ClaudeSettings,
        }
    }
}

impl From<InvalidManual> for CommandError {
    fn from(error: InvalidManual) -> Self {
        match error {
            InvalidManual::Windows => Self::NoValues,
            InvalidManual::Percent => Self::InvalidPercent,
            InvalidManual::Reset => Self::InvalidReset,
        }
    }
}

pub(crate) fn core<'a>(storage: &'a State<'_, Storage>) -> Result<&'a Core, CommandError> {
    storage.core.as_ref().map_err(|_| CommandError::Storage)
}

pub(crate) fn parse_id(id: &str) -> Result<AccountId, CommandError> {
    AccountId::parse(id).map_err(|_| CommandError::NotFound)
}

fn parse_alias(alias: &str) -> Result<Alias, CommandError> {
    Alias::new(alias.trim()).map_err(|_| CommandError::InvalidName)
}

fn new_account(provider: &str, alias: &str) -> Result<NewAccount, CommandError> {
    Ok(NewAccount {
        provider_id: ProviderId::new(provider).map_err(|_| CommandError::NotFound)?,
        alias: parse_alias(alias)?,
        color: NO_COLOR.into(),
    })
}

fn parse_values(values: &[ManualValue]) -> Result<Vec<ManualEntry>, CommandError> {
    values
        .iter()
        .map(|value| {
            let resets_at = value
                .resets_at
                .map(|ms| UtcDateTime::from_unix_timestamp(ms.div_euclid(1000)))
                .transpose()
                .map_err(|_| CommandError::InvalidReset)?;
            Ok(ManualEntry {
                window: match value.limit {
                    ManualLimit::FiveHours => ManualWindow::FiveHours,
                    ManualLimit::Weekly => ManualWindow::Weekly,
                    ManualLimit::Monthly => ManualWindow::Monthly,
                },
                percent_left: value.percent_left,
                resets_at,
            })
        })
        .collect()
}

async fn find(core: &Core, id: AccountId) -> Result<Account, CommandError> {
    let accounts = core.database.list_accounts().await?;
    accounts
        .into_iter()
        .find(|a| a.id == id)
        .ok_or(CommandError::NotFound)
}

fn is_manual(account: &Account) -> bool {
    MANUAL_PROVIDERS.contains(&account.provider_id.as_str())
}

/// Returns every account as it is now.
#[tauri::command]
pub(crate) async fn list_overview(storage: State<'_, Storage>) -> Result<Overview, CommandError> {
    let core = core(&storage)?;
    let paused = is_paused(&core.database).await;
    Ok(overview::read(&core.database, paused, UtcDateTime::now()).await?)
}

/// Syncs one account, or every account that has something to sync, and waits for the results.
#[tauri::command]
pub(crate) async fn sync_accounts(
    storage: State<'_, Storage>,
    id: Option<String>,
) -> Result<Vec<SyncResult>, CommandError> {
    let core = core(&storage)?;
    let ids = match id {
        Some(id) => vec![parse_id(&id)?],
        None => core
            .database
            .list_accounts()
            .await?
            .iter()
            .filter(|a| !a.paused && !is_manual(a))
            .map(|a| a.id)
            .collect(),
    };
    let tasks: Vec<_> = ids
        .into_iter()
        .map(|id| {
            let engine = std::sync::Arc::clone(&core.engine);
            tauri::async_runtime::spawn(async move { engine.sync(id, Trigger::Manual).await })
        })
        .collect();
    let mut results = Vec::with_capacity(tasks.len());
    for task in tasks {
        results.push(task.await.map_or(SyncResult::Skipped, Into::into));
    }
    Ok(results)
}

/// Pauses or resumes every scheduled sync, also after the app starts again.
#[tauri::command]
pub(crate) async fn set_monitoring_paused(
    app: AppHandle,
    storage: State<'_, Storage>,
    paused: bool,
) -> Result<(), CommandError> {
    let core = core(&storage)?;
    set_paused(&core.database, paused).await?;
    core.engine.set_paused(paused);
    announce(&app);
    Ok(())
}

/// Asks for a key in the Windows prompt, checks it with the provider, and adds the account.
#[tauri::command]
pub(crate) async fn connect_with_key(
    app: AppHandle,
    window: WebviewWindow,
    storage: State<'_, Storage>,
    provider: String,
    alias: String,
) -> Result<String, CommandError> {
    let core = core(&storage)?;
    if provider != OPENCODE_GO {
        return Err(CommandError::NotFound);
    }
    let new = new_account(&provider, &alias)?;
    // Before asking for the key, so that nobody pastes it in vain.
    let taken = core.database.list_accounts().await?;
    if taken
        .iter()
        .any(|a| a.provider_id == new.provider_id && a.alias == new.alias)
    {
        return Err(CommandError::Duplicate);
    }
    let secret = ask(core, &storage, &window, new.alias.as_str()).await?;
    let account = core
        .accounts
        .add_with_secret(new, &secret, UtcDateTime::now())
        .await?;
    drop(secret);
    core.engine.sync(account.id, Trigger::Manual).await;
    announce(&app);
    Ok(account.id.to_string())
}

/// Replaces the key of an account, for example after it expired.
#[tauri::command]
pub(crate) async fn replace_key(
    app: AppHandle,
    window: WebviewWindow,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), CommandError> {
    let core = core(&storage)?;
    let account = find(core, parse_id(&id)?).await?;
    if account.provider_id.as_str() != OPENCODE_GO {
        return Err(CommandError::NotFound);
    }
    let secret = ask(core, &storage, &window, account.alias.as_str()).await?;
    core.accounts.replace_secret(account.id, &secret).await?;
    drop(secret);
    core.engine.end_cooldown(account.id);
    core.engine.sync(account.id, Trigger::Manual).await;
    announce(&app);
    Ok(())
}

/// Shows the Windows prompt over `window` and returns a key that the provider accepts.
async fn ask(
    core: &Core,
    storage: &Storage,
    window: &WebviewWindow,
    alias: &str,
) -> Result<Secret, CommandError> {
    let _one_prompt = core.prompt.try_lock().map_err(|_| CommandError::Busy)?;
    let adapter = core.opencode_go.as_ref().ok_or(CommandError::Provider)?;
    let language = locale(current_preferences(storage).await);
    let message = texts::load(language)
        .map_err(|_| CommandError::Window)?
        .prompt
        .opencode_go;
    let parent = window.hwnd().map_err(|_| CommandError::Window)?.0 as isize;
    let alias = alias.to_owned();
    let secret = tauri::async_runtime::spawn_blocking(move || {
        let text = PromptText {
            title: "Argos",
            message: &message,
            account: &alias,
        };
        ask_for_secret(text, parent)
    })
    .await
    .map_err(|_| CommandError::Window)?
    .map_err(|error| match error {
        PromptError::Cancelled => CommandError::Cancelled,
        PromptError::Invalid(_) => CommandError::InvalidKey,
        PromptError::System(_) => CommandError::Window,
    })?;
    adapter.verify(&secret).await?;
    Ok(secret)
}

/// Opens the sign-in page of the provider in the browser and adds the account when the user completed it.
/// The official CLI keeps the session.
#[tauri::command]
pub(crate) async fn connect_with_browser(
    app: AppHandle,
    storage: State<'_, Storage>,
    provider: String,
    alias: String,
) -> Result<String, CommandError> {
    let core = core(&storage)?;
    if provider != CODEX && provider != COPILOT {
        return Err(CommandError::NotFound);
    }
    let _one_sign_in = core.prompt.try_lock().map_err(|_| CommandError::Busy)?;
    check_installed(core, &provider)?;
    let account = core
        .accounts
        .add_with_profile(new_account(&provider, &alias)?, UtcDateTime::now())
        .await?;
    let signed_in = sign_in(&app, core, &account).await;
    finish_adding(&app, core, account.id, signed_in).await
}

/// Adds an account that needs no sign-in: the official tool of the provider already has it on this computer.
#[tauri::command]
pub(crate) async fn connect_local(
    app: AppHandle,
    storage: State<'_, Storage>,
    provider: String,
    alias: String,
) -> Result<String, CommandError> {
    let core = core(&storage)?;
    if provider != CLAUDE && provider != ANTIGRAVITY {
        return Err(CommandError::NotFound);
    }
    let _one_connection = core.prompt.try_lock().map_err(|_| CommandError::Busy)?;
    if provider == ANTIGRAVITY {
        let agy = core.antigravity.as_ref().ok_or(CommandError::Provider)?;
        agy.check_installed().await?;
    }
    let account = core
        .accounts
        .add_with_profile(new_account(&provider, &alias)?, UtcDateTime::now())
        .await?;
    // The tool has one account, so a second one here would only repeat it.
    if let Err(error) = core
        .accounts
        .finish_sign_in(account.id, THIS_COMPUTER)
        .await
    {
        // Not through the provider, because that would disconnect the first account.
        core.database.delete_account(account.id).await?;
        let _ = core.accounts.profiles.remove(account.id);
        return Err(identity_error(error));
    }
    let connected = if provider == CLAUDE {
        let claude = core.claude.as_ref().ok_or(CommandError::Provider)?;
        claude.connect().map_err(Into::into)
    } else {
        Ok(())
    };
    finish_adding(&app, core, account.id, connected).await
}

/// Shows what connecting Claude would change, without changing it. `None` when it is already connected.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn status_line_change(
    storage: State<'_, Storage>,
) -> Result<Option<StatusLineView>, CommandError> {
    let core = core(&storage)?;
    let claude = core.claude.as_ref().ok_or(CommandError::Provider)?;
    if claude.is_connected() {
        return Ok(None);
    }
    let change = claude.preview()?;
    let file = change.file.to_string_lossy();
    Ok(Some(StatusLineView {
        // Windows writes long paths with a prefix that nobody types.
        file: file.strip_prefix(r"\\?\").unwrap_or(&file).to_owned(),
        before: change.before,
        after: change.after,
    }))
}

/// Puts Argos again into the settings of Claude Code, for example after the user changed them.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn reconnect_status_line(storage: State<'_, Storage>) -> Result<(), CommandError> {
    let core = core(&storage)?;
    let claude = core.claude.as_ref().ok_or(CommandError::Provider)?;
    if !claude.is_connected() {
        claude.connect()?;
    }
    Ok(())
}

/// Undoes a new account whose connection failed, or reads its limits.
async fn finish_adding(
    app: &AppHandle,
    core: &Core,
    id: AccountId,
    connected: Result<(), CommandError>,
) -> Result<String, CommandError> {
    if let Err(error) = connected {
        // It also closes a session of someone who already has an account. If this fails, the account stays
        // listed and paused, and the user can delete it.
        let _ = core.accounts.delete(id, Revocation::Skip).await;
        announce(app);
        return Err(error);
    }
    core.engine.sync(id, Trigger::Manual).await;
    announce(app);
    Ok(id.to_string())
}

/// Signs in again to an account whose session ended.
#[tauri::command]
pub(crate) async fn sign_in_again(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), CommandError> {
    let core = core(&storage)?;
    let account = find(core, parse_id(&id)?).await?;
    let provider = account.provider_id.as_str();
    if provider != CODEX && provider != COPILOT {
        return Err(CommandError::NotFound);
    }
    let _one_sign_in = core.prompt.try_lock().map_err(|_| CommandError::Busy)?;
    check_installed(core, provider)?;
    let before = core.accounts.begin_sign_in_again(account.id).await?;
    announce(&app);
    core.engine.stop(account.id).await;
    let result = sign_in(&app, core, &account).await;
    let current = match &result {
        Ok(()) => before.identity_hash.clone(),
        // It can fail or be cancelled after someone signed in.
        Err(_) => identity(core, &account).await?,
    };
    // An account that just got its first owner is ready.
    if result.is_err() || before.identity_hash.is_some() {
        core.accounts
            .settle_sign_in(&before, current.as_deref())
            .await?;
    }
    announce(&app);
    result?;
    core.engine.end_cooldown(account.id);
    core.engine.sync(account.id, Trigger::Manual).await;
    announce(&app);
    Ok(())
}

/// Stops waiting for the browser.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn cancel_sign_in(storage: State<'_, Storage>) -> Result<(), CommandError> {
    core(&storage)?.cancel_sign_in.notify_waiters();
    Ok(())
}

fn check_installed(core: &Core, provider: &str) -> Result<(), CommandError> {
    if provider == COPILOT {
        let copilot = core.copilot.as_ref().ok_or(CommandError::Provider)?;
        copilot.check_installed()?;
    } else {
        let codex = core.codex.as_ref().ok_or(CommandError::Provider)?;
        codex.check_installed()?;
    }
    Ok(())
}

async fn sign_in(app: &AppHandle, core: &Core, account: &Account) -> Result<(), CommandError> {
    let open = |address: &str| tauri_plugin_opener::open_url(address, None::<&str>).is_ok();
    let provider = account.provider_id.as_str();
    let work = async {
        if provider == COPILOT {
            let copilot = core.copilot.as_ref().ok_or(CommandError::Provider)?;
            let show = |page: &str, code: &str| {
                let message = SignInCode {
                    page: page.to_owned(),
                    code: code.to_owned(),
                };
                app.emit_to(DASHBOARD, "sign_in_code", message).is_ok() && open(page)
            };
            Ok::<_, CommandError>(copilot.sign_in(account.id, show).await?)
        } else {
            let codex = core.codex.as_ref().ok_or(CommandError::Provider)?;
            Ok(codex.sign_in(account.id, open).await?)
        }
    };
    let identity = tokio::select! {
        result = work => result?,
        () = core.cancel_sign_in.notified() => return Err(CommandError::Cancelled),
    };
    let hash = identity.hash(&identity_salt(&core.database).await?, provider);
    core.accounts
        .finish_sign_in(account.id, &hash)
        .await
        .map_err(identity_error)
}

/// Who has the session of an account now, if that can be known.
async fn identity(core: &Core, account: &Account) -> Result<Option<String>, CommandError> {
    let provider = account.provider_id.as_str();
    let found = if provider == COPILOT {
        let copilot = core.copilot.as_ref().ok_or(CommandError::Provider)?;
        copilot.identity(account.id).await
    } else {
        let codex = core.codex.as_ref().ok_or(CommandError::Provider)?;
        codex.identity(account.id).await
    };
    let salt = identity_salt(&core.database).await?;
    Ok(found.map(|identity| identity.hash(&salt, provider)))
}

fn identity_error(error: AccountError) -> CommandError {
    match error {
        AccountError::Store(StoreError::Duplicate) => CommandError::AccountInUse,
        error => error.into(),
    }
}

/// Adds an account whose values the user types.
#[tauri::command]
pub(crate) async fn add_manual_account(
    app: AppHandle,
    storage: State<'_, Storage>,
    provider: String,
    alias: String,
    values: Vec<ManualValue>,
) -> Result<String, CommandError> {
    let core = core(&storage)?;
    if !MANUAL_PROVIDERS.contains(&provider.as_str()) {
        return Err(CommandError::NotFound);
    }
    let id = add_manual(core, new_account(&provider, &alias)?, &values).await?;
    announce(&app);
    Ok(id.to_string())
}

async fn add_manual(
    core: &Core,
    new: NewAccount,
    values: &[ManualValue],
) -> Result<AccountId, CommandError> {
    let (entries, now) = (parse_values(values)?, UtcDateTime::now());
    // Checked first, so that wrong values do not leave an empty account.
    manual_measurements(AccountId::new(uuid::Uuid::nil()), &entries, now)?;
    let account = core.accounts.add_manual(new, now).await?;
    let measurements = manual_measurements(account.id, &entries, now)?;
    core.database
        .record_success(account.id, &measurements, now, None)
        .await?;
    Ok(account.id)
}

/// Replaces the values of a manual account.
#[tauri::command]
pub(crate) async fn record_manual(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    values: Vec<ManualValue>,
) -> Result<(), CommandError> {
    let core = core(&storage)?;
    let account = find(core, parse_id(&id)?).await?;
    // Typed values must never replace the ones of a provider.
    if !is_manual(&account) {
        return Err(CommandError::NotFound);
    }
    let now = UtcDateTime::now();
    let measurements = manual_measurements(account.id, &parse_values(&values)?, now)?;
    core.database
        .record_success(account.id, &measurements, now, None)
        .await?;
    announce(&app);
    Ok(())
}

/// Renames, pauses or resumes an account.
#[tauri::command]
pub(crate) async fn update_account(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    alias: String,
    paused: bool,
) -> Result<(), CommandError> {
    let core = core(&storage)?;
    let account = find(core, parse_id(&id)?).await?;
    let changes = AccountChanges {
        alias: parse_alias(&alias)?,
        color: account.color,
        paused,
    };
    core.database.update_account(account.id, &changes).await?;
    core.engine.wake();
    announce(&app);
    Ok(())
}

/// Deletes an account, its key or session, and its history. With `anyway`, also when the provider session cannot
/// be closed.
#[tauri::command]
pub(crate) async fn delete_account(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    anyway: bool,
) -> Result<(), CommandError> {
    let core = core(&storage)?;
    let account = find(core, parse_id(&id)?).await?;
    // Someone could be signing in to it, and that session would stay without an account.
    let _no_sign_in = if is_manual(&account) {
        None
    } else {
        Some(core.prompt.try_lock().map_err(|_| CommandError::Busy)?)
    };
    // A manual account has no provider session to close.
    let revocation = if anyway || is_manual(&account) {
        Revocation::Skip
    } else {
        Revocation::Required
    };
    let result = core.accounts.delete(account.id, revocation).await;
    // Also after an error: the account may be paused now.
    announce(&app);
    result.map(drop).map_err(|error| match error {
        DeletionError::NotFound => CommandError::NotFound,
        DeletionError::StoppedAt(DeletionStep::Revoke) => CommandError::SessionOpen,
        DeletionError::StoppedAt(_) => CommandError::DeletionStopped,
    })
}
