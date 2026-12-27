use std::{
    fs, io,
    path::{Path, PathBuf},
    thread,
    time::Duration,
};

use sqlx::{
    SqlitePool,
    migrate::{MigrateError, Migrator},
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
};
use time::UtcDateTime;

static MIGRATIONS: Migrator = sqlx::migrate!();
const BACKUPS_KEPT: usize = 3;

/// The local database.
#[derive(Debug, Clone)]
pub struct Database {
    pub(crate) writer: SqlitePool,
    pub(crate) reader: SqlitePool,
}

/// Why the database could not be opened.
#[derive(Debug, thiserror::Error)]
pub enum OpenError {
    /// The file is damaged. It was left as it is; see [`restore_backup`].
    #[error("the database is damaged")]
    Damaged,
    /// A newer version of the app wrote the file.
    #[error("the database belongs to a newer version")]
    NewerVersion,
    /// A file operation failed.
    #[error("file error: {}", .0.kind())]
    Io(#[from] io::Error),
    /// SQLite reported another failure.
    #[error("the database could not be opened")]
    Sqlite(#[source] sqlx::Error),
}

impl From<sqlx::Error> for OpenError {
    fn from(error: sqlx::Error) -> Self {
        // SQLITE_CORRUPT and SQLITE_NOTADB; extended codes keep the primary one in the low byte.
        let code = error
            .as_database_error()
            .and_then(|e| e.code()?.parse::<i32>().ok());
        match code.map(|c| c & 0xff) {
            Some(11 | 26) => Self::Damaged,
            _ => Self::Sqlite(error),
        }
    }
}

impl From<MigrateError> for OpenError {
    fn from(error: MigrateError) -> Self {
        match error {
            MigrateError::VersionMissing(_) | MigrateError::VersionTooNew(..) => Self::NewerVersion,
            MigrateError::Execute(e) | MigrateError::ExecuteMigration(e, _) => e.into(),
            other => Self::Sqlite(sqlx::Error::Migrate(Box::new(other))),
        }
    }
}

impl Database {
    /// Opens the database, creating it if needed. An existing file is checked first and copied to
    /// `backup_dir` before any pending migration.
    ///
    /// # Errors
    /// Fails without changing the file when it is damaged or was written by a newer version.
    pub async fn open(file: &Path, backup_dir: &Path, now: UtcDateTime) -> Result<Self, OpenError> {
        let existed = file.try_exists()?;
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)?;
        }
        let options = SqliteConnectOptions::new()
            .filename(file)
            .create_if_missing(true)
            .foreign_keys(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(5))
            .pragma("secure_delete", "ON");
        let writer = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options.clone())
            .await?;
        if let Err(error) = prepare(&writer, existed, backup_dir, now).await {
            writer.close().await;
            return Err(error);
        }
        let reader = SqlitePoolOptions::new()
            .max_connections(2)
            .connect_with(options.create_if_missing(false).pragma("query_only", "ON"))
            .await?;
        Ok(Self { writer, reader })
    }

    /// Closes every connection.
    pub async fn close(&self) {
        self.reader.close().await;
        self.writer.close().await;
    }
}

async fn prepare(
    pool: &SqlitePool,
    existed: bool,
    backup_dir: &Path,
    now: UtcDateTime,
) -> Result<(), OpenError> {
    if existed {
        let result: String = sqlx::query_scalar("PRAGMA quick_check(1)")
            .fetch_one(pool)
            .await?;
        if result != "ok" {
            return Err(OpenError::Damaged);
        }
        if let Some(applied) = last_migration(pool).await? {
            let latest = MIGRATIONS.iter().map(|m| m.version).max().unwrap_or(0);
            if applied > latest {
                return Err(OpenError::NewerVersion);
            }
            if applied < latest {
                back_up(pool, backup_dir, now).await?;
            }
        }
    }
    Ok(MIGRATIONS.run(pool).await?)
}

/// `None` when the file has no migrations table, which means that it has no data yet.
async fn last_migration(pool: &SqlitePool) -> Result<Option<i64>, sqlx::Error> {
    let table: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = '_sqlx_migrations'",
    )
    .fetch_optional(pool)
    .await?;
    if table.is_none() {
        return Ok(None);
    }
    sqlx::query_scalar("SELECT max(version) FROM _sqlx_migrations")
        .fetch_one(pool)
        .await
}

async fn back_up(pool: &SqlitePool, dir: &Path, now: UtcDateTime) -> Result<(), OpenError> {
    fs::create_dir_all(dir)?;
    // It gets its name when it is complete and on the disk, so that half a copy is never offered.
    let partial = dir.join("argos.partial");
    if partial.try_exists()? {
        fs::remove_file(&partial)?;
    }
    sqlx::query("VACUUM INTO ?")
        .bind(partial.to_string_lossy().into_owned())
        .execute(pool)
        .await?;
    fs::File::options().write(true).open(&partial)?.sync_all()?;
    rename(&partial, &free_name(dir, now, "sqlite")?)?;
    for old in list_backups(dir)?.into_iter().skip(BACKUPS_KEPT) {
        fs::remove_file(old)?;
    }
    Ok(())
}

/// A name that sorts by time and does not exist yet.
fn free_name(dir: &Path, now: UtcDateTime, extension: &str) -> io::Result<PathBuf> {
    let mut seconds = now.unix_timestamp();
    loop {
        let path = dir.join(format!("argos-{seconds:012}.{extension}"));
        if !path.try_exists()? {
            return Ok(path);
        }
        seconds += 1;
    }
}

/// Backups made by this app, newest first. Other files in the directory are ignored.
///
/// # Errors
/// Fails when the directory cannot be read.
pub fn list_backups(dir: &Path) -> io::Result<Vec<PathBuf>> {
    if !dir.try_exists()? {
        return Ok(Vec::new());
    }
    let mut backups = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default();
        let stamp = name
            .strip_prefix("argos-")
            .and_then(|n| n.strip_suffix(".sqlite"));
        if stamp.is_some_and(|s| s.len() == 12 && s.bytes().all(|b| b.is_ascii_digit())) {
            backups.push(path);
        }
    }
    backups.sort_unstable_by(|a, b| b.cmp(a));
    Ok(backups)
}

/// Renames a file. Windows refuses while another program, such as an antivirus, has it open, and that
/// usually lasts a moment, so it is tried for two seconds.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    const ATTEMPTS: u32 = 40;
    for _ in 1..ATTEMPTS {
        match fs::rename(from, to) {
            Err(error) if is_in_use(&error) => thread::sleep(Duration::from_millis(50)),
            result => return result,
        }
    }
    fs::rename(from, to)
}

fn is_in_use(error: &io::Error) -> bool {
    const ACCESS_DENIED: i32 = 5;
    const SHARING_VIOLATION: i32 = 32;
    cfg!(windows)
        && matches!(
            error.raw_os_error(),
            Some(ACCESS_DENIED | SHARING_VIOLATION)
        )
}

/// Replaces a damaged database with a backup, or with nothing to start again. The damaged file is kept,
/// and its new path is returned.
/// The database must be closed.
///
/// # Errors
/// Fails when a file cannot be copied or renamed. The damaged file is never deleted.
pub fn restore_backup(file: &Path, backup: Option<&Path>, now: UtcDateTime) -> io::Result<PathBuf> {
    let dir = file.parent().unwrap_or(Path::new("."));
    let kept = free_name(dir, now, "damaged")?;
    // Copy first: if the disk is full, nothing has changed yet.
    let incoming = file.with_extension("restoring");
    if let Some(backup) = backup {
        fs::copy(backup, &incoming)?;
    }
    rename(file, &kept)?;
    for suffix in ["-wal", "-shm"] {
        // These belong to the damaged file and must not be applied to the backup.
        let side = |path: &Path| PathBuf::from(format!("{}{suffix}", path.display()));
        if side(file).try_exists()? {
            rename(&side(file), &side(&kept))?;
        }
    }
    if backup.is_some() {
        rename(&incoming, file)?;
    }
    Ok(kept)
}
