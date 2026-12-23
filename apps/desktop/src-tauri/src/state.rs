//! Joins the use cases with the database, Windows and the providers.

use std::{
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use app_core::{
    AccountRepository, AccountService, Adapters, ProviderAdapter, SettingsRepository, SyncEngine,
    SyncOutcome, SystemClock, Trigger,
};
use core_domain::ProviderId;
use providers::{Antigravity, CLAUDE, Claude, Codex, Copilot, OpenCodeGo};
use secrets::CredentialManager;
use storage::{Database, OpenError, ProfileDirectories};
use tauri::{AppHandle, Emitter, async_runtime::JoinHandle};
use time::UtcDateTime;
use tokio::sync::{Mutex, Notify};

use crate::alerts;

/// Tells every window to read the overview again.
const CHANGED: &str = "overview_changed";
/// How often the app looks for new values of Claude Code. It only reads the date of one file.
const LOOK: Duration = Duration::from_secs(10);
const PAUSED: &str = "monitoring_paused";
const SALT: &str = "identity_salt";

pub(crate) type Engine = SyncEngine<Database, SystemClock>;
type Accounts = AccountService<Database, CredentialManager, ProfileDirectories, Arc<Engine>>;

/// The core, or why the database could not be opened. The app still runs, to explain the problem.
pub(crate) struct Storage {
    pub(crate) data: PathBuf,
    pub(crate) core: Result<Core, OpenError>,
}

/// Everything that needs the database.
pub(crate) struct Core {
    pub(crate) database: Database,
    pub(crate) engine: Arc<Engine>,
    pub(crate) accounts: Accounts,
    /// `None` when the web client could not be prepared.
    pub(crate) opencode_go: Option<Arc<OpenCodeGo<CredentialManager>>>,
    /// These four are `None` only if a constant is wrong; see their constructors.
    pub(crate) claude: Option<Arc<Claude>>,
    pub(crate) antigravity: Option<Arc<Antigravity>>,
    pub(crate) copilot: Option<Arc<Copilot<ProfileDirectories>>>,
    pub(crate) codex: Option<Arc<Codex<ProfileDirectories>>>,
    /// Held while the user connects an account, so that there is one prompt or sign-in at a time.
    pub(crate) prompt: Mutex<()>,
    /// Stops the sign-in that waits for the browser.
    pub(crate) cancel_sign_in: Notify,
}

impl Storage {
    pub(crate) async fn open(data: PathBuf, credentials: CredentialManager) -> Self {
        let core = Core::open(&data, credentials).await;
        Self { data, core }
    }

    pub(crate) fn file(&self) -> PathBuf {
        file(&self.data)
    }

    pub(crate) fn backups(&self) -> PathBuf {
        backups(&self.data)
    }
}

fn file(data: &Path) -> PathBuf {
    data.join("argos.sqlite")
}

fn backups(data: &Path) -> PathBuf {
    data.join("backups")
}

impl Core {
    pub(crate) async fn open(
        data: &Path,
        credentials: CredentialManager,
    ) -> Result<Self, OpenError> {
        let database = Database::open(&file(data), &backups(data), UtcDateTime::now()).await?;
        let opencode_go = OpenCodeGo::new(credentials, Arc::new(SystemClock))
            .ok()
            .map(Arc::new);
        // An empty directory, so that a CLI finds no project there. Without it each CLI reports its failure.
        let work_dir = data.join("work");
        let _ = std::fs::create_dir_all(&work_dir);
        let clock = || Arc::new(SystemClock);
        let profiles = || ProfileDirectories::new(data);
        // The program comes next to the app.
        let bridge = std::env::current_exe()
            .unwrap_or_default()
            .with_file_name("statusline-bridge.exe");
        let claude = Claude::new(data, bridge, clock()).ok().map(Arc::new);
        if let Some(claude) = &claude {
            claude.refresh();
        }
        let codex = Codex::new(profiles(), work_dir.clone(), clock())
            .ok()
            .map(Arc::new);
        let copilot = Copilot::new(profiles(), work_dir.clone(), clock())
            .ok()
            .map(Arc::new);
        let antigravity = Antigravity::new(work_dir, clock()).ok().map(Arc::new);
        let adapters = [
            adapter(opencode_go.as_ref()),
            adapter(claude.as_ref()),
            adapter(codex.as_ref()),
            adapter(copilot.as_ref()),
            adapter(antigravity.as_ref()),
        ];
        let adapters = adapters.into_iter().flatten();
        let engine = Arc::new(SyncEngine::new(
            database.clone(),
            SystemClock,
            Adapters::new(adapters),
            None,
        ));
        engine.set_paused(is_paused(&database).await);
        let accounts = AccountService {
            records: database.clone(),
            secrets: credentials,
            profiles: ProfileDirectories::new(data),
            sessions: Arc::clone(&engine),
        };
        Ok(Self {
            database,
            engine,
            accounts,
            opencode_go,
            claude,
            antigravity,
            copilot,
            codex,
            prompt: Mutex::new(()),
            cancel_sign_in: Notify::new(),
        })
    }

    /// Starts the schedule and tells the windows about each change. Returns the tasks, to stop them.
    pub(crate) fn run(&self, app: &AppHandle) -> [JoinHandle<()>; 4] {
        let mut changes = self.engine.changes();
        let app = app.clone();
        [
            tauri::async_runtime::spawn(alerts::watch(
                app.clone(),
                self.database.clone(),
                self.engine.changes(),
            )),
            tauri::async_runtime::spawn(Arc::clone(&self.engine).run()),
            tauri::async_runtime::spawn(follow_claude(
                self.claude.clone(),
                self.database.clone(),
                Arc::clone(&self.engine),
            )),
            tauri::async_runtime::spawn(async move {
                while changes.changed().await.is_ok() {
                    announce(&app);
                }
            }),
        ]
    }
}

fn adapter<A: ProviderAdapter + 'static>(
    adapter: Option<&Arc<A>>,
) -> Option<Arc<dyn ProviderAdapter>> {
    adapter.map(|adapter| Arc::clone(adapter) as Arc<dyn ProviderAdapter>)
}

/// Reads the values of Claude Code each time that it leaves new ones. Nothing else schedules them.
async fn follow_claude(claude: Option<Arc<Claude>>, database: Database, engine: Arc<Engine>) {
    let (Some(claude), Ok(provider)) = (claude, ProviderId::new(CLAUDE)) else {
        return;
    };
    let mut seen = None;
    loop {
        tokio::time::sleep(LOOK).await;
        let changed = claude.last_change();
        if changed == seen || changed.is_none() || is_paused(&database).await {
            continue;
        }
        let accounts = database.list_accounts().await.unwrap_or_default();
        let Some(account) = accounts.iter().find(|a| a.provider_id == provider) else {
            continue;
        };
        // After any other result, such as a sync that was a moment ago, it looks again.
        if let SyncOutcome::Updated | SyncOutcome::Failed(_) =
            engine.sync(account.id, Trigger::Scheduled).await
        {
            seen = changed;
        }
    }
}

/// Tells the windows that the overview changed.
pub(crate) fn announce(app: &AppHandle) {
    // A window that is closing cannot receive it, and does not need it.
    let _ = app.emit(CHANGED, ());
}

/// A random text of this computer, so that a stored hash says nothing to anyone else.
pub(crate) async fn identity_salt(
    settings: &impl SettingsRepository,
) -> Result<String, app_core::StoreError> {
    if let Some(salt) = settings.setting(SALT).await? {
        return Ok(salt);
    }
    let salt = uuid::Uuid::new_v4().to_string();
    settings.set_setting(SALT, &salt).await?;
    Ok(salt)
}

/// Whether the user paused every scheduled sync. An unreadable value counts as not paused.
pub(crate) async fn is_paused(settings: &impl SettingsRepository) -> bool {
    matches!(settings.setting(PAUSED).await, Ok(Some(value)) if value == "1")
}

pub(crate) async fn set_paused(
    settings: &impl SettingsRepository,
    paused: bool,
) -> Result<(), app_core::StoreError> {
    settings
        .set_setting(PAUSED, if paused { "1" } else { "0" })
        .await
}
