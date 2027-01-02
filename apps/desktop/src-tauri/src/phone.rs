//! Read-only web page for the phone of the owner, published by `tailscale serve`.
//!
//! The server listens only on loopback, is off until the owner turns it on, and keeps nothing on disk.
//! A phone sees data only after the owner approves its comparison code on this computer.

use std::{
    convert::Infallible,
    future::Future,
    net::{Ipv4Addr, SocketAddr},
    pin::Pin,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant},
};

use hyper::{
    Method, Request, Response, StatusCode,
    body::{Bytes, Incoming},
    header::{self, HeaderMap, HeaderName, HeaderValue},
    http::request::Parts,
    server::conn::http1,
    service::service_fn,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::Serialize;
use tauri::State;
use time::UtcDateTime;
use tokio::{
    net::{TcpListener, TcpStream},
    task::{JoinHandle, JoinSet},
    time::{sleep, timeout},
};

use crate::state::Storage;

/// `tailscale serve` forwards HTTPS port 8444 to this port. 8444 is not a port that Funnel can publish.
const PORT: u16 = 47821;
const HTTPS_PORT: &str = ":8444";
const COOKIE: &str = "__Host-argos";
const PENDING_LIFE: Duration = Duration::from_mins(2);
/// Also the `Max-Age` of the cookie.
const SESSION_LIFE: Duration = Duration::from_hours(24);
const MAX_CONNECTIONS: usize = 8;
const MAX_HEADERS: usize = 48;
const MAX_HEAD_BYTES: usize = 16 * 1024;
const MAX_LOGIN_BYTES: usize = 320;
const HEAD_TIMEOUT: Duration = Duration::from_secs(5);
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(15);
const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(5);
const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; \
    manifest-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const HTML: &str = "text/html; charset=utf-8";
const SCRIPT: &str = "text/javascript; charset=utf-8";
const STYLE: &str = "text/css; charset=utf-8";
const MANIFEST: &str = "application/manifest+json";
const PNG: &str = "image/png";
const SVG: &str = "image/svg+xml";
const JSON: &str = "application/json";
const TEXT: &str = "text/plain; charset=utf-8";
/// For the owner who followed a link to the page from somewhere else.
const OPEN_DIRECTLY: &str = "Open the Tailscale Serve address of Argos directly in the browser.\n\
    Abre directamente en el navegador la dirección de Tailscale Serve de Argos.\n";

type Body = http_body_util::Full<Bytes>;
type Snapshot = Pin<Box<dyn Future<Output = Option<Vec<u8>>> + Send>>;
/// The argument says whether the owner allowed the names of accounts and models.
type Source = Arc<dyn Fn(bool) -> Snapshot + Send + Sync>;

/// What the window of the app shows. It carries no token.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PhoneStatus {
    enabled: bool,
    /// The comparison code of the phone that waits for an answer.
    pending: Option<String>,
    connected: bool,
    /// Only for an approved phone that may see the custom names.
    share_names: bool,
}

/// Why a command failed, without detail.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum PhoneError {
    Phone,
}

/// The one phone that asked to see the data.
struct Session {
    token: String,
    code: String,
    login: HeaderValue,
    host: String,
    created: Instant,
    approved: bool,
    /// Set by the approval and never changed after it.
    share_names: bool,
}

#[derive(Default)]
struct Access {
    /// Set when the server stops. A request that is still running gets nothing.
    revoked: bool,
    session: Option<Session>,
}

impl Access {
    /// The session, after forgetting it if it expired.
    fn current(&mut self, now: Instant) -> Option<&mut Session> {
        let expired = self.session.as_ref().is_some_and(|session| {
            let life = if session.approved {
                SESSION_LIFE
            } else {
                PENDING_LIFE
            };
            now.saturating_duration_since(session.created) >= life
        });
        if expired {
            self.session = None;
        }
        self.session.as_mut()
    }
}

struct Shared {
    access: Mutex<Access>,
    source: Source,
}

struct Running {
    shared: Arc<Shared>,
    task: JoinHandle<()>,
}

/// The server of the current run of the app, off by default.
#[derive(Default)]
pub(crate) struct Phone {
    running: Mutex<Option<Running>>,
}

impl Phone {
    /// Forgets the phone and closes the server and its connections.
    pub(crate) fn stop(&self) {
        drop(self.revoke());
    }

    /// Revokes at once. The returned task ends when the port and the connections are closed.
    fn revoke(&self) -> Option<JoinHandle<()>> {
        let running = lock(&self.running).take()?;
        {
            let mut access = lock(&running.shared.access);
            access.revoked = true;
            access.session = None;
        }
        running.task.abort();
        Some(running.task)
    }

    /// Needs a Tokio runtime. A running server is left as it is.
    fn start(&self, address: SocketAddr, source: Source) -> Result<(), PhoneError> {
        let mut running = lock(&self.running);
        if running.is_none() {
            let listener = listen(address).map_err(|_| PhoneError::Phone)?;
            let shared = Arc::new(Shared {
                access: Mutex::default(),
                source,
            });
            let task = tokio::spawn(serve(listener, Arc::clone(&shared)));
            *running = Some(Running { shared, task });
        }
        Ok(())
    }

    fn status(&self, now: Instant) -> PhoneStatus {
        let running = lock(&self.running);
        let mut status = PhoneStatus {
            enabled: running.is_some(),
            pending: None,
            connected: false,
            share_names: false,
        };
        if let Some(running) = running.as_ref()
            && let Some(session) = lock(&running.shared.access).current(now)
        {
            status.connected = session.approved;
            status.share_names = session.approved && session.share_names;
            status.pending = (!session.approved).then(|| session.code.clone());
        }
        status
    }

    /// Forgets the approved phone and leaves the server on. A phone that waits stays.
    fn unlink(&self, now: Instant) -> Result<(), PhoneError> {
        let running = lock(&self.running);
        let running = running.as_ref().ok_or(PhoneError::Phone)?;
        let mut access = lock(&running.shared.access);
        if access.current(now).is_some_and(|session| session.approved) {
            access.session = None;
        }
        Ok(())
    }

    /// Answers the request with this code. Any other code changes nothing.
    fn decide(
        &self,
        code: &str,
        approve: bool,
        share_names: bool,
        now: Instant,
    ) -> Result<(), PhoneError> {
        let running = lock(&self.running);
        let running = running.as_ref().ok_or(PhoneError::Phone)?;
        let mut access = lock(&running.shared.access);
        let session = access
            .current(now)
            .filter(|session| !session.approved && session.code == code)
            .ok_or(PhoneError::Phone)?;
        if approve {
            session.approved = true;
            session.share_names = share_names;
        } else {
            access.session = None;
        }
        Ok(())
    }
}

impl Drop for Phone {
    fn drop(&mut self) {
        self.stop();
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn listen(address: SocketAddr) -> std::io::Result<TcpListener> {
    let listener = std::net::TcpListener::bind(address)?;
    listener.set_nonblocking(true)?;
    TcpListener::from_std(listener)
}

/// Aborting this task drops the set, which aborts every connection.
async fn serve(listener: TcpListener, shared: Arc<Shared>) {
    let mut connections = JoinSet::new();
    loop {
        let Ok((stream, _)) = listener.accept().await else {
            sleep(Duration::from_millis(100)).await;
            continue;
        };
        while connections.try_join_next().is_some() {}
        // Beyond the limit the connection is closed at once.
        if connections.len() < MAX_CONNECTIONS {
            connections.spawn(connection(stream, Arc::clone(&shared)));
        }
    }
}

async fn connection(stream: TcpStream, shared: Arc<Shared>) {
    let service = service_fn(move |request: Request<Incoming>| {
        let shared = Arc::clone(&shared);
        // The body is never read.
        let (parts, _) = request.into_parts();
        async move { Ok::<_, Infallible>(respond(&shared, parts, Instant::now()).await) }
    });
    let connection = http1::Builder::new()
        .timer(TokioTimer::new())
        .header_read_timeout(HEAD_TIMEOUT)
        .keep_alive(false)
        .max_headers(MAX_HEADERS)
        .max_buf_size(MAX_HEAD_BYTES)
        .serve_connection(TokioIo::new(stream), service);
    // A broken or slow client has nothing to be told, and nothing is logged.
    let _ = timeout(CONNECTION_TIMEOUT, connection).await;
}

/// The value of a header that appears exactly once.
fn single(headers: &HeaderMap, name: impl header::AsHeaderName) -> Option<&HeaderValue> {
    let mut values = headers.get_all(name).iter();
    values.next().filter(|_| values.next().is_none())
}

/// `device.tailnet.ts.net:8444`
fn valid_host(host: &str) -> bool {
    let Some(name) = host.strip_suffix(HTTPS_PORT) else {
        return false;
    };
    let labels: Vec<&str> = name.split('.').collect();
    name.len() <= 253
        && matches!(labels.as_slice(), [_, _, "ts", "net"])
        && labels.iter().all(|label| {
            (1..=63).contains(&label.len())
                && label
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}

/// The host and the Tailscale user of a request that may be answered.
fn caller(parts: &Parts) -> Option<(&str, &HeaderValue)> {
    // Only the origin form: a full URL could name another host.
    if parts.uri.scheme().is_some() || parts.uri.authority().is_some() {
        return None;
    }
    // Funnel publishes to the whole internet.
    if parts.headers.contains_key("tailscale-funnel-request") || !own_fetch(&parts.headers) {
        return None;
    }
    let host = single(&parts.headers, header::HOST)?.to_str().ok()?;

    let login = single(&parts.headers, "tailscale-user-login")?;
    let length = login.as_bytes().trim_ascii().len();
    if !valid_host(host) || length == 0 || login.len() > MAX_LOGIN_BYTES {
        return None;
    }
    if parts.headers.contains_key(header::ORIGIN) && !same_origin(&parts.headers, host) {
        return None;
    }
    Some((host, login))
}

/// Browsers say where a request comes from. Only the own page, or the owner typing the address, may ask.
fn own_fetch(headers: &HeaderMap) -> bool {
    !headers.contains_key("sec-fetch-site")
        || single(headers, "sec-fetch-site")
            .is_some_and(|site| site == "same-origin" || site == "none")
}

fn same_origin(headers: &HeaderMap, host: &str) -> bool {
    single(headers, header::ORIGIN)
        .and_then(|origin| origin.to_str().ok())
        .and_then(|origin| origin.strip_prefix("https://"))
        == Some(host)
}

fn has_body(headers: &HeaderMap) -> bool {
    headers.contains_key(header::TRANSFER_ENCODING)
        || headers
            .get_all(header::CONTENT_LENGTH)
            .iter()
            .any(|length| length != "0")
}

/// The token of the session cookie, if it was sent exactly once.
fn cookie(headers: &HeaderMap) -> Option<&str> {
    let mut tokens = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .filter(|(name, _)| *name == COOKIE)
        .map(|(_, token)| token);
    tokens.next().filter(|_| tokens.next().is_none())
}

enum Standing {
    Unknown,
    Pending(String),
    Approved { share_names: bool },
}

/// What the sender of this request may see now.
fn standing(shared: &Shared, parts: &Parts, now: Instant) -> Standing {
    let Some((host, login)) = caller(parts) else {
        return Standing::Unknown;
    };
    let token = cookie(&parts.headers);
    let mut access = lock(&shared.access);
    if access.revoked {
        return Standing::Unknown;
    }
    match access.current(now) {
        Some(session)
            if token == Some(session.token.as_str())
                && session.host == host
                && session.login == login =>
        {
            if session.approved {
                Standing::Approved {
                    share_names: session.share_names,
                }
            } else {
                Standing::Pending(session.code.clone())
            }
        }
        _ => Standing::Unknown,
    }
}

async fn respond(shared: &Shared, parts: Parts, now: Instant) -> Response<Body> {
    let started = Instant::now();
    if caller(&parts).is_none() {
        if parts.method == Method::GET && parts.uri.path() == "/" {
            let text = Bytes::from_static(OPEN_DIRECTLY.as_bytes());
            return reply(StatusCode::FORBIDDEN, TEXT, text);
        }
        return empty(StatusCode::FORBIDDEN);
    }
    if lock(&shared.access).revoked {
        return empty(StatusCode::FORBIDDEN);
    }
    if has_body(&parts.headers) {
        return empty(StatusCode::BAD_REQUEST);
    }
    if parts.uri.query().is_some() {
        return empty(StatusCode::NOT_FOUND);
    }
    let path = parts.uri.path();
    let asset: Option<(&str, &'static [u8])> = match path {
        "/" => Some((HTML, include_bytes!("../../phone/index.html"))),
        "/app.js" => Some((SCRIPT, include_bytes!("../../phone/app.js"))),
        "/app.css" => Some((STYLE, include_bytes!("../../phone/app.css"))),
        "/manifest.webmanifest" => {
            Some((MANIFEST, include_bytes!("../../phone/manifest.webmanifest")))
        }
        "/icon-192.png" => Some((PNG, include_bytes!("../../phone/icon-192.png"))),
        "/icon-512.png" => Some((PNG, include_bytes!("../../phone/icon-512.png"))),
        "/logos/claude.svg" => Some((SVG, include_bytes!("../../src/logos/claude.svg"))),
        "/logos/codex.svg" => Some((SVG, include_bytes!("../../src/logos/codex.svg"))),
        "/logos/copilot.svg" => Some((SVG, include_bytes!("../../src/logos/copilot.svg"))),
        "/logos/gemini.svg" => Some((SVG, include_bytes!("../../src/logos/gemini.svg"))),
        "/logos/antigravity.svg" => Some((SVG, include_bytes!("../../src/logos/antigravity.svg"))),
        "/logos/opencode.svg" => Some((SVG, include_bytes!("../../src/logos/opencode.svg"))),
        "/api/pair" | "/api/snapshot" => None,
        _ => return empty(StatusCode::NOT_FOUND),
    };
    let allowed = if path == "/api/pair" {
        Method::POST
    } else {
        Method::GET
    };
    if parts.method != allowed {
        let mut response = empty(StatusCode::METHOD_NOT_ALLOWED);
        let allow = if allowed == Method::POST {
            "POST"
        } else {
            "GET"
        };
        response
            .headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static(allow));
        return response;
    }
    if let Some((kind, bytes)) = asset {
        return reply(StatusCode::OK, kind, Bytes::from_static(bytes));
    }
    if path == "/api/pair" {
        return pair(shared, &parts, now);
    }
    match standing(shared, &parts, now) {
        Standing::Unknown => empty(StatusCode::UNAUTHORIZED),
        Standing::Pending(code) => code_reply(StatusCode::ACCEPTED, &code),
        Standing::Approved { share_names } => {
            let data = timeout(SNAPSHOT_TIMEOUT, (shared.source)(share_names)).await;
            // The owner may have turned it off, or the session expired, while the data was read.
            if !matches!(
                standing(shared, &parts, now + started.elapsed()),
                Standing::Approved { .. }
            ) {
                return empty(StatusCode::UNAUTHORIZED);
            }
            match data {
                Ok(Some(bytes)) => reply(StatusCode::OK, JSON, bytes.into()),
                _ => empty(StatusCode::SERVICE_UNAVAILABLE),
            }
        }
    }
}

fn pair(shared: &Shared, parts: &Parts, now: Instant) -> Response<Body> {
    let Some((host, login)) = caller(parts) else {
        return empty(StatusCode::FORBIDDEN);
    };
    // A page of another site cannot set this header without a preflight, which is never allowed.
    let own_page = same_origin(&parts.headers, host)
        && single(&parts.headers, HeaderName::from_static("x-argos"))
            .is_some_and(|value| value == "1");
    if !own_page {
        return empty(StatusCode::FORBIDDEN);
    }
    let mut access = lock(&shared.access);
    if access.revoked {
        return empty(StatusCode::FORBIDDEN);
    }
    if let Some(session) = access.current(now) {
        // Locked until the owner unlinks it; a request that waits ends on its own.
        return empty(if session.approved {
            StatusCode::LOCKED
        } else {
            StatusCode::CONFLICT
        });
    }
    let token = uuid::Uuid::new_v4().simple().to_string();
    // Random on its own, so that the public code says nothing about the cookie.
    let code = format!("{:08}", uuid::Uuid::new_v4().as_u128() % 100_000_000);
    let set_cookie = format!(
        "{COOKIE}={token}; Path=/; Max-Age={}; Secure; HttpOnly; SameSite=Strict",
        SESSION_LIFE.as_secs()
    );
    let Ok(set_cookie) = HeaderValue::from_str(&set_cookie) else {
        return empty(StatusCode::SERVICE_UNAVAILABLE);
    };
    let mut response = code_reply(StatusCode::OK, &code);
    response
        .headers_mut()
        .insert(header::SET_COOKIE, set_cookie);
    access.session = Some(Session {
        token,
        code,
        login: login.clone(),
        host: host.to_owned(),
        created: now,
        approved: false,
        share_names: false,
    });
    response
}

/// The code has only digits, so it needs no escaping.
fn code_reply(status: StatusCode, code: &str) -> Response<Body> {
    reply(status, JSON, format!(r#"{{"code":"{code}"}}"#).into())
}

fn empty(status: StatusCode) -> Response<Body> {
    reply(status, TEXT, Bytes::new())
}

fn reply(status: StatusCode, kind: &'static str, bytes: Bytes) -> Response<Body> {
    let mut response = Response::new(Body::new(bytes));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    for (name, value) in [
        (header::CONTENT_TYPE, kind),
        (header::CACHE_CONTROL, "no-store"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::CONTENT_SECURITY_POLICY, CSP),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}

fn source(storage: &Storage) -> Result<Source, PhoneError> {
    let core = storage.core.as_ref().map_err(|_| PhoneError::Phone)?;
    let database = core.database.clone();
    let engine = Arc::clone(&core.engine);
    Ok(Arc::new(move |share_names| {
        let database = database.clone();
        let paused = engine.is_paused();
        Box::pin(async move {
            crate::phone_snapshot::snapshot(&database, paused, UtcDateTime::now(), share_names)
                .await
                .ok()
        })
    }))
}

/// Whether the phone page is on, and who asks for it.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn phone_status(phone: State<'_, Phone>) -> PhoneStatus {
    phone.status(Instant::now())
}

/// Turns the phone page on until the app closes.
#[tauri::command]
pub(crate) async fn start_phone(
    phone: State<'_, Phone>,
    storage: State<'_, Storage>,
) -> Result<PhoneStatus, PhoneError> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, PORT));
    phone.start(address, source(&storage)?)?;
    Ok(phone.status(Instant::now()))
}

/// Turns the phone page off and forgets the phone.
#[tauri::command]
pub(crate) async fn stop_phone(phone: State<'_, Phone>) -> Result<PhoneStatus, PhoneError> {
    if let Some(task) = phone.revoke() {
        // It ends as cancelled.
        let _ = task.await;
    }
    Ok(phone.status(Instant::now()))
}

/// Forgets the approved phone without turning the page off.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state by value.
pub(crate) fn unlink_phone(phone: State<'_, Phone>) -> Result<PhoneStatus, PhoneError> {
    let now = Instant::now();
    phone.unlink(now)?;
    Ok(phone.status(now))
}

/// Approves or rejects the phone that shows this code.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri gives the state and the code by value.
pub(crate) fn decide_phone(
    phone: State<'_, Phone>,
    code: String,
    approve: bool,
    share_names: bool,
) -> Result<PhoneStatus, PhoneError> {
    let now = Instant::now();
    phone.decide(&code, approve, share_names, now)?;
    Ok(phone.status(now))
}

#[cfg(test)]
mod tests;
