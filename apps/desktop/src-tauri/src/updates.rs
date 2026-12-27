//! Finds new versions of the app and installs one when the user asks for it.
//!
//! The plugin checks the signature. This module decides which addresses are allowed.

use std::time::Duration;

use app_core::SettingsRepository;
use reqwest::{Client, ClientBuilder, StatusCode, redirect::Policy};
use serde::Serialize;
use storage::Database;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Url};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use time::UtcDateTime;
use tokio::sync::{Mutex, Notify};

use crate::{ipc::CommandError, state::Storage};

/// Tells the window that there is something new to show.
const CHANGED: &str = "update_changed";
const AUTOMATIC: &str = "update_automatic";
const CHECKED_AT: &str = "update_checked_at";
/// This version and the newer one that it found.
const FOUND: &str = "update_found";
const THIS: &str = env!("CARGO_PKG_VERSION");
/// The start of the app has more urgent work.
const FIRST_LOOK: Duration = Duration::from_mins(1);
const LOOK: Duration = Duration::from_hours(1);
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_mins(10);
const MAX_REDIRECTS: usize = 5;
/// Where GitHub sends the download of a release.
const DOWNLOAD_HOSTS: [&str; 2] = [
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
];

#[derive(Default)]
pub(crate) struct Updates {
    /// The new version, if one was found.
    found: Mutex<Option<Update>>,
    /// Held during a check or an installation, so that there is one at a time.
    turn: Mutex<()>,
    /// The user just accepted the daily check.
    accepted: Notify,
}

impl Updates {
    /// Waits for the next time to look.
    async fn pause(&self) {
        tokio::select! {
            () = tokio::time::sleep(LOOK) => {}
            () = self.accepted.notified() => {}
        }
    }
}

/// What the window shows about new versions.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
pub(crate) struct UpdateView {
    /// Whether the app looks once a day. `null` until the user decides.
    automatic: Option<bool>,
    /// The new version, if there is one.
    available: Option<String>,
    /// The last check that worked, in Unix milliseconds.
    #[cfg_attr(test, ts(type = "number | null"))]
    #[serde(rename = "checkedAt")]
    checked_at: Option<i64>,
}

/// The one address that the app asks, from the configuration that is part of the program.
fn endpoint<R: Runtime>(app: &AppHandle<R>) -> Option<Url> {
    let updater = app.config().plugins.0.get("updater")?;
    updater.get("endpoints")?.get(0)?.as_str()?.parse().ok()
}

/// The list of versions has no signature of its own, so it must not choose where the app downloads from.
fn is_release_of(endpoint: &Url, download: &Url) -> bool {
    let Some((repository, _)) = endpoint.path().split_once("/releases/") else {
        return false;
    };
    download.origin() == endpoint.origin()
        && download
            .path()
            .starts_with(&format!("{repository}/releases/download/"))
}

fn redirects(endpoint: &Url) -> Policy {
    let origin = endpoint.origin();
    Policy::custom(move |attempt| {
        let url = attempt.url();
        let known = url.origin() == origin
            || (url.scheme() == "https"
                && url
                    .host_str()
                    .is_some_and(|host| DOWNLOAD_HOSTS.contains(&host)));
        if known && attempt.previous().len() <= MAX_REDIRECTS {
            attempt.follow()
        } else {
            attempt.error("this address is not allowed")
        }
    })
}

#[allow(clippy::needless_pass_by_value)] // Used with `map_err`.
fn cause(error: Error) -> CommandError {
    match error {
        Error::Reqwest(error) if error.is_redirect() => CommandError::UpdateRefused,
        Error::Reqwest(error) if error.is_connect() || error.is_timeout() => CommandError::Offline,
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::MissingSignedVersion
        | Error::SignedVersionMismatch { .. } => CommandError::UpdateRefused,
        _ => CommandError::UpdateFailed,
    }
}

/// The rules of every request about new versions.
fn configure(client: ClientBuilder, endpoint: &Url) -> ClientBuilder {
    client
        .https_only(endpoint.scheme() == "https")
        .redirect(redirects(endpoint))
        .referer(false)
        .user_agent(concat!("argos/", env!("CARGO_PKG_VERSION")))
}

/// Whether GitHub says that there is no list of versions. The plugin gives the same error for every answer that is
/// not a success, and a server that fails must not pass as "nothing new".
async fn nothing_published(endpoint: &Url) -> bool {
    let client = configure(Client::builder().timeout(CHECK_TIMEOUT), endpoint).build();
    let Ok(client) = client else { return false };
    let answer = client.get(endpoint.clone()).send().await;
    answer.is_ok_and(|answer| answer.status() == StatusCode::NOT_FOUND)
}

/// Asks for the newest version. `None` when it is this one, or when none was published yet.
async fn find<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Update>, CommandError> {
    let endpoint = endpoint(app).ok_or(CommandError::UpdateFailed)?;
    let from = endpoint.clone();
    let updater = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .configure_client(move |client| configure(client, &from))
        .build()
        .map_err(cause)?;
    let mut update = match updater.check().await {
        Ok(Some(update)) => update,
        Ok(None) => return Ok(None),
        Err(Error::ReleaseNotFound) if nothing_published(&endpoint).await => return Ok(None),
        Err(error) => return Err(cause(error)),
    };
    if !is_release_of(&endpoint, &update.download_url) {
        return Err(CommandError::UpdateRefused);
    }
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    Ok(Some(update))
}

/// Downloads the installer. Fails unless its signature is of the owner and of this same version.
async fn fetch(update: &Update) -> Result<Vec<u8>, CommandError> {
    update.download(|_, _| {}, || {}).await.map_err(cause)
}

fn now() -> i64 {
    UtcDateTime::now().unix_timestamp() * 1000
}

async fn automatic(settings: &impl SettingsRepository) -> Option<bool> {
    match settings.setting(AUTOMATIC).await.ok()??.as_str() {
        "1" => Some(true),
        "0" => Some(false),
        _ => None,
    }
}

async fn checked_at(settings: &impl SettingsRepository) -> Option<i64> {
    settings.setting(CHECKED_AT).await.ok()??.parse().ok()
}

/// Whether the daily check should run. A date in the future comes from a wrong clock.
fn is_due(automatic: Option<bool>, checked_at: Option<i64>, now: i64) -> bool {
    automatic == Some(true)
        && checked_at.is_none_or(|at| !(0..DAY_MS).contains(&now.saturating_sub(at)))
}

fn database(storage: &Storage) -> Option<&Database> {
    storage.core.as_ref().ok().map(|core| &core.database)
}

/// Keeps what a check found, so that the user still sees it after the app starts again.
async fn remember(settings: &impl SettingsRepository, found: Option<&str>) {
    // Without the date, it only asks again sooner.
    let _ = settings.set_setting(CHECKED_AT, &now().to_string()).await;
    let found = found.map_or_else(String::new, |version| format!("{THIS} {version}"));
    let _ = settings.set_setting(FOUND, &found).await;
}

/// What an earlier run of this same version found. After an update it no longer says anything.
async fn remembered(settings: &impl SettingsRepository) -> Option<String> {
    let text = settings.setting(FOUND).await.ok()??;
    let (from, version) = text.split_once(' ')?;
    (from == THIS).then(|| version.to_owned())
}

async fn check(app: &AppHandle, settings: Option<&Database>) -> Result<(), CommandError> {
    let updates = app.state::<Updates>();
    let _turn = updates.turn.try_lock().map_err(|_| CommandError::Busy)?;
    look(app, &updates, settings).await
}

/// Asks now. The caller has the turn.
async fn look(
    app: &AppHandle,
    updates: &Updates,
    settings: Option<&Database>,
) -> Result<(), CommandError> {
    let found = find(app).await?;
    if let Some(settings) = settings {
        remember(
            settings,
            found.as_ref().map(|update| update.version.as_str()),
        )
        .await;
    }
    *updates.found.lock().await = found;
    Ok(())
}

/// Looks once a day, if the user accepted it.
pub(crate) async fn watch(app: AppHandle) {
    tokio::time::sleep(FIRST_LOOK).await;
    loop {
        if let Ok(core) = &app.state::<Storage>().core {
            let last = checked_at(&core.database).await;
            if is_due(automatic(&core.database).await, last, now())
                && check(&app, Some(&core.database)).await.is_ok()
            {
                // A window that is closing cannot receive it, and does not need it.
                let _ = app.emit(CHANGED, ());
            }
        }
        // After a failure it tries again in an hour.
        app.state::<Updates>().pause().await;
    }
}

async fn view(updates: &Updates, settings: Option<&impl SettingsRepository>) -> UpdateView {
    let found = updates.found.lock().await;
    let available = found.as_ref().map(|update| update.version.clone());
    drop(found);
    let (automatic, checked_at, before) = match settings {
        Some(settings) => (
            automatic(settings).await,
            checked_at(settings).await,
            remembered(settings).await,
        ),
        None => (None, None, None),
    };
    UpdateView {
        automatic,
        available: available.or(before),
        checked_at,
    }
}

/// What is known about new versions. It does not use the network.
#[tauri::command]
pub(crate) async fn get_updates(
    storage: State<'_, Storage>,
    updates: State<'_, Updates>,
) -> Result<UpdateView, CommandError> {
    Ok(view(&updates, database(&storage)).await)
}

/// Turns the daily check on or off.
#[tauri::command]
pub(crate) async fn set_automatic_updates(
    storage: State<'_, Storage>,
    updates: State<'_, Updates>,
    enabled: bool,
) -> Result<(), CommandError> {
    let core = storage.core.as_ref().map_err(|_| CommandError::Storage)?;
    core.database
        .set_setting(AUTOMATIC, if enabled { "1" } else { "0" })
        .await
        .map_err(|_| CommandError::Storage)?;
    if enabled {
        updates.accepted.notify_one();
    }
    Ok(())
}

/// Looks for a new version now. It also works when the local data cannot be opened.
#[tauri::command]
pub(crate) async fn check_updates(
    app: AppHandle,
    storage: State<'_, Storage>,
    updates: State<'_, Updates>,
) -> Result<UpdateView, CommandError> {
    check(&app, database(&storage)).await?;
    let _ = app.emit(CHANGED, ());
    Ok(view(&updates, database(&storage)).await)
}

/// Downloads the version that was found, checks it, and starts its installer, which opens the app again.
/// After a success it does not return.
#[tauri::command]
pub(crate) async fn install_update(
    app: AppHandle,
    storage: State<'_, Storage>,
    updates: State<'_, Updates>,
) -> Result<(), CommandError> {
    // Not in the middle of a sign-in.
    let _prompt = match &storage.core {
        Ok(core) => Some(core.prompt.try_lock().map_err(|_| CommandError::Busy)?),
        Err(_) => None,
    };
    let _turn = updates.turn.try_lock().map_err(|_| CommandError::Busy)?;
    if updates.found.lock().await.is_none() {
        // It was found before the app started again, so only its number is known.
        look(&app, &updates, database(&storage)).await?;
        let _ = app.emit(CHANGED, ());
    }
    let found = updates.found.lock().await.clone();
    let update = found.ok_or(CommandError::UpdateFailed)?;
    let installer = fetch(&update).await?;
    // It ends the process. SQLite undoes a write that was not complete, and Windows ends the official tools.
    tauri::async_runtime::spawn_blocking(move || update.install(installer))
        .await
        .map_err(|_| CommandError::UpdateFailed)?
        .map_err(cause)
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::{Arc, Mutex as SyncMutex},
    };

    use serde_json::json;
    use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};

    use super::*;

    // Made for this test with `tauri signer sign`. The private keys were thrown away.
    const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDczN0VDQjYzQUU5ODhCQjMKUldTemk1aXVZOHQrYzVXL1dBdE8veS9KMGw2WnQ1aVN4dlZsNUNwRW93dmR3SFVVRUI0ZVdIRlIK";
    /// `new installer`, signed as 0.2.0.
    const GOOD: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTemk1aXVZOHQrY3lBR1BtTFEyUzNlakdvSDNNRi9QYyswcStoRTIwUDhZcG5GY0NyT0kzems0VGJRUUcyZml5L1c1S2xTWGU5b2FvSVUwT09kc0lRZDdnb0tGVi9zM0FVPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3OTgyMTA2CWZpbGU6bmV3LmJpbgl2ZXJzaW9uOjAuMi4wCmEwU3ZXbzlBbm9IOC8ydzZETGlvTDBzcWdRdEZnNWpVa09FT2drL2NSRGNSUEIrc1JFbzd6SS9CT1I1Uk9qTE9XVHkzK3N0K0M2Vis1K29CclBIZEFRPT0K";
    /// The same, signed with another key.
    const OTHER_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUcFQyVnJXdElJSmR2bFVZVVlKOVg0RHFSZS9KOE5lMk1FZkNncmpDTUQwVGVRNGNYYzZ4SkxpakZabGNtanlnMUZwZ0FuL1poYjZ0NmpKb0Z3U2RDU1ZvWmliaHlmU0FFPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3OTgyMTA3CWZpbGU6bmV3LmJpbgl2ZXJzaW9uOjAuMi4wCjNCV01yUkxIMVg3S2gvWGQ1cmRVRXpMU0RrRTNySUxEMHJCSjRSTGJnQWtkZTdxa1VId2hhK2JWS1BtdmEwWnBXSTFUNEFQcFM4NFFseUp2RjNJVERnPT0K";
    /// `old installer`, signed with the right key as 0.0.9.
    const OLD: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTemk1aXVZOHQrY3lGcEdIMUU0Q2ppd1FSeUkwUTBFeVQzNDlBUnpOMkVUaW1GS2N6OEJRV0F6anU1WnlBM1hRczBkQURxZHpYbEpPTFY1em0rK0M1SVFLSVpKUW0zSVFvPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3OTgyMTA4CWZpbGU6b2xkLmJpbgl2ZXJzaW9uOjAuMC45ClhxdGhJTmtucVI5ejRFa1Zndk1MZEV0K1owdTlUdFFzR0xNaDdzQU9tclozVHlHb3ppMkpJc1l2T1NIekRSY29ibXBkSU5TbjZQSVZqZGMvdkhhbkRRPT0K";
    /// `new installer`, signed with the right key but without its version.
    const NO_VERSION: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTemk1aXVZOHQrYzdwSjVNZzZxMXg2TStYVzYrZ3M4TTU5WUJPVE1RcUZNVzd0TXB2ZnN1d3FsN2dzcUV5UlZrVVNiQTBrSnMya0xoYVcxaFJmVHh6L003aXc1cjMyRXdBPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3OTgyMTA5CWZpbGU6bmV3LmJpbgpsdmhBRVU2b1VpSVZpTTRnazQ5SDJ1SERVVThTUEp0NGdnelNYaFhXTWdCZi9waThXUTFwOFZwOXAzMCt0Mzc5Tml3TUExSTJoa3p0eWcyNWh0eTlBZz09Cg==";

    const RELEASE: &str = "/o/r/releases/download/v0.2.0/setup.exe";

    /// A server that knows one list and one file, and the addresses that it was asked for.
    struct Site {
        base: String,
        asked: Arc<SyncMutex<Vec<String>>>,
    }

    impl Site {
        /// `list` gets the address of the server. `file` is a complete HTTP answer.
        fn new(list: impl Fn(&str) -> serde_json::Value, file: String) -> Self {
            Self::serve(|base| answer(&list(base).to_string()), file)
        }

        /// Both are complete HTTP answers.
        fn serve(list: impl Fn(&str) -> String, file: String) -> Self {
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}", server.local_addr().unwrap());
            let list = list(&base);
            let asked = Arc::new(SyncMutex::new(Vec::new()));
            let log = Arc::clone(&asked);
            std::thread::spawn(move || {
                for stream in server.incoming() {
                    let mut stream = stream.unwrap();
                    let mut request = [0; 4096];
                    let size = stream.read(&mut request).unwrap();
                    let text = String::from_utf8_lossy(&request[..size]);
                    let path = text.split(' ').nth(1).unwrap_or_default().to_owned();
                    let body = if path.ends_with("latest.json") {
                        &list
                    } else {
                        &file
                    };
                    log.lock().unwrap().push(path);
                    stream.write_all(body.as_bytes()).unwrap();
                }
            });
            Self { base, asked }
        }

        fn asked(&self) -> Vec<String> {
            self.asked.lock().unwrap().clone()
        }

        fn app(&self) -> tauri::App<MockRuntime> {
            let mut context = mock_context(noop_assets());
            context.config_mut().version = Some("0.1.0".into());
            context.config_mut().plugins.0.insert(
                "updater".into(),
                json!({
                    "pubkey": KEY,
                    "requireSignedVersion": true,
                    "dangerousInsecureTransportProtocol": true,
                    "endpoints": [format!("{}/o/r/releases/latest/download/latest.json", self.base)],
                }),
            );
            mock_builder()
                .plugin(tauri_plugin_updater::Builder::new().build())
                .build(context)
                .unwrap()
        }

        /// What the user would install.
        async fn installer(&self) -> Result<Option<Vec<u8>>, CommandError> {
            let app = self.app();
            match find(app.handle()).await? {
                Some(update) => fetch(&update).await.map(Some),
                None => Ok(None),
            }
        }
    }

    fn answer(body: &str) -> String {
        let size = body.len();
        format!("HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n{body}")
    }

    fn list(version: &str, signature: &str, url: &str) -> serde_json::Value {
        json!({ "version": version, "platforms": { "windows-x86_64": { "signature": signature, "url": url } } })
    }

    async fn install(
        version: &str,
        signature: &str,
        file: &str,
    ) -> Result<Option<Vec<u8>>, CommandError> {
        let site = Site::new(
            |base| list(version, signature, &format!("{base}{RELEASE}")),
            answer(file),
        );
        site.installer().await
    }

    fn refused<T>(result: &Result<T, CommandError>) -> bool {
        matches!(result, Err(CommandError::UpdateRefused))
    }

    #[tokio::test]
    async fn a_signed_new_version_is_accepted() {
        let installer = install("0.2.0", GOOD, "new installer").await.unwrap();
        assert_eq!(installer.unwrap(), b"new installer");
    }

    #[tokio::test]
    async fn a_changed_installer_is_refused() {
        assert!(refused(&install("0.2.0", GOOD, "bad installer").await));
    }

    #[tokio::test]
    async fn another_key_is_refused() {
        assert!(refused(&install("0.2.0", OTHER_KEY, "new installer").await));
        assert!(refused(&install("0.2.0", "", "new installer").await));
    }

    #[tokio::test]
    async fn an_old_version_cannot_pass_as_a_new_one() {
        assert!(refused(&install("0.2.0", OLD, "old installer").await));
        assert!(refused(
            &install("0.2.0", NO_VERSION, "new installer").await
        ));
    }

    #[tokio::test]
    async fn the_same_or_an_older_version_is_no_update() {
        for version in ["0.1.0", "0.0.9"] {
            let result = install(version, GOOD, "new installer").await;
            assert!(matches!(result, Ok(None)), "{version}");
        }
    }

    #[tokio::test]
    async fn the_list_cannot_send_the_app_to_another_place() {
        let other = Site::new(|_| json!({}), answer("new installer"));
        let elsewhere = format!("{}{RELEASE}", other.base);
        let site = Site::new(|_| list("0.2.0", GOOD, &elsewhere), answer(""));
        assert!(refused(&site.installer().await));

        // The right address, which then redirects.
        let redirect = format!(
            "HTTP/1.1 302 Found\r\nLocation: {elsewhere}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
        let site = Site::new(
            |base| list("0.2.0", GOOD, &format!("{base}{RELEASE}")),
            redirect,
        );
        assert!(refused(&site.installer().await));
        assert_eq!(site.asked().len(), 2);
        assert_eq!(other.asked(), Vec::<String>::new());
    }

    #[tokio::test]
    async fn no_connection_and_a_wrong_answer_are_different() {
        let site = Site::new(|_| json!({ "message": "Not Found" }), answer(""));
        let result = site.installer().await;
        assert!(matches!(result, Err(CommandError::UpdateFailed)));

        // Bound but not listening: it refuses connections, and no other test can take the port.
        let closed = tokio::net::TcpSocket::new_v4().unwrap();
        closed.bind("127.0.0.1:0".parse().unwrap()).unwrap();
        let base = format!("http://{}", closed.local_addr().unwrap());
        let site = Site {
            base,
            asked: Arc::default(),
        };
        assert!(matches!(site.installer().await, Err(CommandError::Offline)));
    }

    #[tokio::test]
    async fn nothing_published_is_no_update_but_a_failing_server_is_an_error() {
        let status = |status: &str| {
            let text =
                format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            Site::serve(move |_| text.clone(), answer(""))
        };
        let result = status("404 Not Found").installer().await;
        assert!(matches!(result, Ok(None)));
        for failure in ["500 Internal Server Error", "429 Too Many Requests"] {
            let result = status(failure).installer().await;
            assert!(
                matches!(result, Err(CommandError::UpdateFailed)),
                "{failure}"
            );
        }
    }

    #[test]
    fn only_releases_of_this_repository_are_downloaded() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &config["plugins"]["updater"];
        assert_eq!(updater["requireSignedVersion"], true);
        let endpoint: Url = updater["endpoints"][0].as_str().unwrap().parse().unwrap();
        assert_eq!(endpoint.scheme(), "https");
        let allowed = |url: &str| is_release_of(&endpoint, &url.parse().unwrap());
        let own = "https://github.com/JaredChR/QuotaTracker/releases/download/v0.2.0/a.exe";
        assert!(allowed(own));
        for url in [
            "http://github.com/JaredChR/QuotaTracker/releases/download/v0.2.0/a.exe",
            "https://github.com.example.org/JaredChR/QuotaTracker/releases/download/v0.2.0/a.exe",
            "https://github.com:8443/JaredChR/QuotaTracker/releases/download/v0.2.0/a.exe",
            "https://github.com/someone/QuotaTracker/releases/download/v0.2.0/a.exe",
            "https://github.com/JaredChR/QuotaTracker/releases/download/../../../../someone/x/a.exe",
            "https://github.com/JaredChR/QuotaTracker/raw/main/a.exe",
        ] {
            assert!(!allowed(url), "{url}");
        }
    }

    #[tokio::test]
    async fn a_version_that_was_found_is_still_offered_after_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.sqlite");
        let db = Database::open(&file, dir.path(), UtcDateTime::UNIX_EPOCH)
            .await
            .unwrap();
        // Nothing in memory, as when the app starts.
        let offered = async || view(&Updates::default(), Some(&db)).await.available;
        assert_eq!(offered().await, None);
        remember(&db, Some("9.0.0")).await;
        assert_eq!(offered().await.as_deref(), Some("9.0.0"));
        // A later check found nothing, for example because the release was withdrawn.
        remember(&db, None).await;
        assert_eq!(offered().await, None);
        // It was found by the version before this one, so this may be the one that was installed.
        db.set_setting(FOUND, "0.0.1 9.0.0").await.unwrap();
        assert_eq!(offered().await, None);
        db.close().await;
    }

    #[tokio::test]
    async fn accepting_the_daily_check_does_not_wait_for_the_next_hour() {
        let updates = Updates::default();
        let soon = Duration::from_millis(20);
        assert!(tokio::time::timeout(soon, updates.pause()).await.is_err());
        updates.accepted.notify_one();
        assert!(tokio::time::timeout(soon, updates.pause()).await.is_ok());
    }

    #[test]
    fn the_daily_check_needs_permission_and_a_day() {
        let day = DAY_MS;
        assert!(!is_due(None, None, day));
        assert!(!is_due(Some(false), None, day));
        assert!(is_due(Some(true), None, day));
        assert!(!is_due(Some(true), Some(1), day));
        assert!(is_due(Some(true), Some(0), day));
        assert!(is_due(Some(true), Some(day + 1), day));
    }
}
