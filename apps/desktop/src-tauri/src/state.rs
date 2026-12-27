//! Joins the use cases with the database, Windows and the providers.

use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

use app_core::{
    AccountService, Adapters, ProviderAdapter, SettingsRepository, SyncEngine, SystemClock,
};
use providers::{Antigravity, Claude, Codex, Copilot, OpenCodeGo, restore_status_line};
use secrets::CredentialManager;
use storage::{Database, OpenError, ProfileDirectories};
use tauri::{AppHandle, Emitter, async_runtime::JoinHandle};
use time::UtcDateTime;
use tokio::sync::{Mutex, watch};

use crate::alerts;

/// Tells every window to read the overview again.
const CHANGED: &str = "overview_changed";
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
    /// Serialize changes from the dashboard and the tray, including the write to disk.
    pub(crate) monitoring: Mutex<()>,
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
    pub(crate) cancel_sign_in: watch::Sender<()>,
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
        // If it fails, the next start tries again.
        let _ = restore_status_line(data);
        let claude = Claude::new(work_dir.clone(), clock()).ok().map(Arc::new);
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
            monitoring: Mutex::new(()),
            accounts,
            opencode_go,
            claude,
            antigravity,
            copilot,
            codex,
            prompt: Mutex::new(()),
            cancel_sign_in: watch::Sender::new(()),
        })
    }

    /// Starts the schedule and tells the windows about each change. Returns the tasks, to stop them.
    pub(crate) fn run(&self, app: &AppHandle) -> [JoinHandle<()>; 3] {
        let mut changes = self.engine.changes();
        let app = app.clone();
        [
            tauri::async_runtime::spawn(alerts::watch(
                app.clone(),
                self.database.clone(),
                self.engine.changes(),
            )),
            tauri::async_runtime::spawn(Arc::clone(&self.engine).run()),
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

/// Only a missing preference or an explicit "0" allows automatic sync on startup.
pub(crate) async fn is_paused(settings: &impl SettingsRepository) -> bool {
    match settings.setting(PAUSED).await {
        Ok(value) => !matches!(value.as_deref(), None | Some("0")),
        Err(_) => true,
    }
}

pub(crate) async fn set_paused(
    settings: &impl SettingsRepository,
    paused: bool,
) -> Result<(), app_core::StoreError> {
    settings
        .set_setting(PAUSED, if paused { "1" } else { "0" })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn only_a_missing_or_explicitly_off_pause_allows_automatic_sync() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&file(dir.path()), dir.path(), UtcDateTime::now())
            .await
            .unwrap();
        assert!(!is_paused(&db).await);
        set_paused(&db, true).await.unwrap();
        assert!(is_paused(&db).await);
        set_paused(&db, false).await.unwrap();
        assert!(!is_paused(&db).await);
        db.set_setting(PAUSED, "invalid").await.unwrap();
        assert!(is_paused(&db).await);
        db.close().await;
        assert!(is_paused(&db).await);
    }
}
