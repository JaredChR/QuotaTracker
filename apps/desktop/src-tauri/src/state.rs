//! Joins the use cases with the database, Windows and the providers.

use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

use app_core::{
    AccountService, Adapters, ProviderAdapter, SettingsRepository, SyncEngine, SystemClock,
};
use providers::OpenCodeGo;
use secrets::CredentialManager;
use storage::{Database, OpenError, ProfileDirectories};
use tauri::{AppHandle, Emitter, async_runtime::JoinHandle};
use time::UtcDateTime;
use tokio::sync::Mutex;

/// Tells every window to read the overview again.
const CHANGED: &str = "overview_changed";
const PAUSED: &str = "monitoring_paused";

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
    /// Held while Windows asks for a key, so that there is one prompt at a time.
    pub(crate) prompt: Mutex<()>,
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
    data.join("cupo.sqlite")
}

fn backups(data: &Path) -> PathBuf {
    data.join("backups")
}

impl Core {
    async fn open(data: &Path, credentials: CredentialManager) -> Result<Self, OpenError> {
        let database = Database::open(&file(data), &backups(data), UtcDateTime::now()).await?;
        let opencode_go = OpenCodeGo::new(credentials, Arc::new(SystemClock))
            .ok()
            .map(Arc::new);
        let adapters = opencode_go
            .iter()
            .map(|adapter| Arc::clone(adapter) as Arc<dyn ProviderAdapter>);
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
            prompt: Mutex::new(()),
        })
    }

    /// Starts the schedule and tells the windows about each change. Returns the tasks, to stop them.
    pub(crate) fn run(&self, app: &AppHandle) -> [JoinHandle<()>; 2] {
        let mut changes = self.engine.changes();
        let app = app.clone();
        [
            tauri::async_runtime::spawn(Arc::clone(&self.engine).run()),
            tauri::async_runtime::spawn(async move {
                while changes.changed().await.is_ok() {
                    announce(&app);
                }
            }),
        ]
    }
}

/// Tells the windows that the overview changed.
pub(crate) fn announce(app: &AppHandle) {
    // A window that is closing cannot receive it, and does not need it.
    let _ = app.emit(CHANGED, ());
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
