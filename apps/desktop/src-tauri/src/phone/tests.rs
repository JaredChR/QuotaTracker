#![allow(clippy::unwrap_used)]

use http_body_util::BodyExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::*;

const HOST: &str = "device.example.ts.net:8444";
const ORIGIN: &str = "https://device.example.ts.net:8444";
const LOGIN: &str = "someone@example.com";

fn data() -> Source {
    Arc::new(|_| Box::pin(async { Some(b"{\"fake\":true}".to_vec()) }))
}

fn shared(source: Source) -> Arc<Shared> {
    Arc::new(Shared {
        access: Mutex::default(),
        source,
    })
}

/// A server state without a socket, to drive the commands.
fn running(shared: &Arc<Shared>) -> Phone {
    Phone {
        running: Mutex::new(Some(Running {
            shared: Arc::clone(shared),
            task: tokio::spawn(std::future::pending()),
        })),
    }
}

fn parts(method: &str, path: &str, headers: &[(&str, &str)]) -> Parts {
    let mut builder = Request::builder().method(method).uri(path);
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    builder.body(()).unwrap().into_parts().0
}

fn get(path: &str, cookie: &str) -> Parts {
    parts(
        "GET",
        path,
        &[
            ("host", HOST),
            ("tailscale-user-login", LOGIN),
            ("cookie", cookie),
        ],
    )
}

fn post() -> Parts {
    parts(
        "POST",
        "/api/pair",
        &[
            ("host", HOST),
            ("tailscale-user-login", LOGIN),
            ("origin", ORIGIN),
            ("x-argos", "1"),
        ],
    )
}

async fn status(shared: &Shared, parts: Parts, now: Instant) -> StatusCode {
    respond(shared, parts, now).await.status()
}

/// Asks to pair, and returns the cookie and the code.
async fn paired(shared: &Shared, now: Instant) -> (String, String) {
    let response = respond(shared, post(), now).await;
    assert_eq!(response.status(), StatusCode::OK);
    let set = response.headers()[header::SET_COOKIE].to_str().unwrap();
    for wanted in [
        "__Host-argos=",
        "; Path=/;",
        "Max-Age=86400",
        "Secure",
        "HttpOnly",
        "SameSite=Strict",
    ] {
        assert!(set.contains(wanted), "{wanted}");
    }
    assert!(!set.contains("Domain"));
    let cookie = set.split(';').next().unwrap().to_owned();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
    let code = body["code"].as_str().unwrap().to_owned();
    assert_eq!(code.len(), 8);
    assert!(code.bytes().all(|c| c.is_ascii_digit()));
    assert!(!cookie.contains(&code));
    (cookie, code)
}

#[tokio::test]
async fn data_is_shown_only_after_the_owner_approves_the_exact_code() {
    let shared = shared(data());
    let phone = running(&shared);
    let now = Instant::now();
    let snapshot = || get("/api/snapshot", "");
    assert_eq!(
        status(&shared, snapshot(), now).await,
        StatusCode::UNAUTHORIZED
    );

    let (cookie, code) = paired(&shared, now).await;
    let waiting = get("/api/snapshot", &cookie);
    assert_eq!(status(&shared, waiting, now).await, StatusCode::ACCEPTED);
    assert_eq!(status(&shared, post(), now).await, StatusCode::CONFLICT);
    assert_eq!(phone.status(now).pending.as_deref(), Some(code.as_str()));
    assert_eq!(phone.decide("x", true, false, now), Err(PhoneError::Phone));
    assert!(!phone.status(now).connected);

    phone.decide(&code, true, false, now).unwrap();
    assert_eq!(
        phone.status(now),
        PhoneStatus {
            enabled: true,
            pending: None,
            connected: true,
            share_names: false
        }
    );
    assert_eq!(
        phone.decide(&code, false, false, now),
        Err(PhoneError::Phone)
    );
    let response = respond(&shared, get("/api/snapshot", &cookie), now).await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(body.as_ref(), b"{\"fake\":true}");
    assert_eq!(
        status(&shared, snapshot(), now).await,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(status(&shared, post(), now).await, StatusCode::LOCKED);
}

#[tokio::test]
async fn unlinking_forgets_only_an_approved_phone_and_keeps_the_server_on() {
    let shared = shared(data());
    let phone = running(&shared);
    let now = Instant::now();
    let (cookie, code) = paired(&shared, now).await;

    // A phone that still waits is answered with its code, not unlinked.
    phone.unlink(now).unwrap();
    assert_eq!(phone.status(now).pending.as_deref(), Some(code.as_str()));

    phone.decide(&code, true, false, now).unwrap();
    phone.unlink(now).unwrap();
    assert_eq!(
        phone.status(now),
        PhoneStatus {
            enabled: true,
            pending: None,
            connected: false,
            share_names: false
        }
    );
    assert_eq!(
        status(&shared, get("/api/snapshot", &cookie), now).await,
        StatusCode::UNAUTHORIZED
    );
    paired(&shared, now).await;

    phone.stop();
    assert_eq!(phone.unlink(now), Err(PhoneError::Phone));
}

/// A source whose made-up alias is there only with permission.
fn named() -> Source {
    Arc::new(|share_names| {
        let body: &[u8] = if share_names {
            b"fake alias"
        } else {
            b"no names"
        };
        Box::pin(async move { Some(body.to_vec()) })
    })
}

async fn read(shared: &Shared, cookie: &str, now: Instant) -> Bytes {
    let response = respond(shared, get("/api/snapshot", cookie), now).await;
    assert_eq!(response.status(), StatusCode::OK);
    response.into_body().collect().await.unwrap().to_bytes()
}

#[tokio::test]
async fn names_are_not_shared_unless_the_approval_says_so() {
    let shared = shared(named());
    let phone = running(&shared);
    let now = Instant::now();
    let (cookie, code) = paired(&shared, now).await;
    assert!(!phone.status(now).share_names);
    phone.decide(&code, true, false, now).unwrap();
    assert!(!phone.status(now).share_names);
    assert_eq!(read(&shared, &cookie, now).await.as_ref(), b"no names");
    // The permission cannot be changed after the approval.
    assert_eq!(phone.decide(&code, true, true, now), Err(PhoneError::Phone));
    assert_eq!(read(&shared, &cookie, now).await.as_ref(), b"no names");
}

#[tokio::test]
async fn unlinking_resets_the_permission_to_share_names() {
    let shared = shared(named());
    let phone = running(&shared);
    let now = Instant::now();
    let (cookie, code) = paired(&shared, now).await;
    phone.decide(&code, true, true, now).unwrap();
    assert!(phone.status(now).share_names);
    assert_eq!(read(&shared, &cookie, now).await.as_ref(), b"fake alias");

    phone.unlink(now).unwrap();
    assert!(!phone.status(now).share_names);
    let (cookie, code) = paired(&shared, now).await;
    phone.decide(&code, true, false, now).unwrap();
    assert!(!phone.status(now).share_names);
    assert_eq!(read(&shared, &cookie, now).await.as_ref(), b"no names");
}

#[tokio::test]
async fn unlinking_wins_over_a_running_read() {
    let now = Instant::now();
    let slot: Arc<Mutex<Option<Arc<Phone>>>> = Arc::default();
    let unlinker = Arc::clone(&slot);
    let shared = shared(Arc::new(move |_| {
        if let Some(phone) = lock(&unlinker).as_ref() {
            let _ = phone.unlink(now);
        }
        Box::pin(async { Some(b"secret".to_vec()) })
    }));
    let phone = Arc::new(running(&shared));
    *lock(&slot) = Some(Arc::clone(&phone));
    let (cookie, code) = paired(&shared, now).await;
    phone.decide(&code, true, false, now).unwrap();
    assert_eq!(
        status(&shared, get("/api/snapshot", &cookie), now).await,
        StatusCode::UNAUTHORIZED
    );
    assert!(phone.status(now).enabled);
    lock(&slot).take();
}

#[tokio::test]
async fn a_refused_start_page_says_to_open_the_address_directly() {
    let shared = shared(data());
    let linked = parts(
        "GET",
        "/",
        &[
            ("host", HOST),
            ("tailscale-user-login", LOGIN),
            ("sec-fetch-site", "cross-site"),
        ],
    );
    let response = respond(&shared, linked, Instant::now()).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        response.headers()[header::CONTENT_TYPE],
        "text/plain; charset=utf-8"
    );
    assert_eq!(response.headers()[header::CONTENT_SECURITY_POLICY], CSP);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(body.as_ref(), OPEN_DIRECTLY.as_bytes());

    for (method, path) in [("GET", "/app.js"), ("GET", "/api/snapshot"), ("POST", "/")] {
        let response = respond(&shared, parts(method, path, &[]), Instant::now()).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        assert!(body.is_empty(), "{method} {path}");
    }
}

#[tokio::test]
async fn a_rejected_phone_gets_nothing_and_may_ask_again() {
    let shared = shared(data());
    let phone = running(&shared);
    let now = Instant::now();
    let (cookie, code) = paired(&shared, now).await;
    phone.decide(&code, false, false, now).unwrap();
    assert_eq!(
        status(&shared, get("/api/snapshot", &cookie), now).await,
        StatusCode::UNAUTHORIZED
    );
    paired(&shared, now).await;
}

#[tokio::test]
async fn requests_and_sessions_expire() {
    let shared = shared(data());
    let phone = running(&shared);
    let start = Instant::now();
    let (cookie, code) = paired(&shared, start).await;
    let late = start + PENDING_LIFE;
    assert_eq!(
        phone.decide(&code, true, false, late),
        Err(PhoneError::Phone)
    );
    assert_eq!(
        status(&shared, get("/api/snapshot", &cookie), late).await,
        StatusCode::UNAUTHORIZED
    );

    let (cookie, code) = paired(&shared, late).await;
    phone.decide(&code, true, false, late).unwrap();
    let almost = late + SESSION_LIFE.checked_sub(Duration::from_secs(1)).unwrap();
    assert_eq!(
        status(&shared, get("/api/snapshot", &cookie), almost).await,
        StatusCode::OK
    );
    let after = late + SESSION_LIFE;
    assert_eq!(
        status(&shared, get("/api/snapshot", &cookie), after).await,
        StatusCode::UNAUTHORIZED
    );
    assert!(!phone.status(after).connected);
}

#[tokio::test]
async fn the_session_belongs_to_one_user_host_and_cookie() {
    let shared = shared(data());
    let phone = running(&shared);
    let now = Instant::now();
    let (cookie, code) = paired(&shared, now).await;
    phone.decide(&code, true, false, now).unwrap();
    for (host, login, cookies) in [
        (HOST, "other@example.com", cookie.clone()),
        ("other.example.ts.net:8444", LOGIN, cookie.clone()),
        (HOST, LOGIN, "__Host-argos=wrong".to_owned()),
        (HOST, LOGIN, format!("{cookie}; {cookie}")),
    ] {
        let request = parts(
            "GET",
            "/api/snapshot",
            &[
                ("host", host),
                ("tailscale-user-login", login),
                ("cookie", &cookies),
            ],
        );
        assert_eq!(
            status(&shared, request, now).await,
            StatusCode::UNAUTHORIZED
        );
    }
}

#[tokio::test]
async fn every_route_needs_a_tailnet_host_and_one_user() {
    let shared = shared(data());
    let now = Instant::now();
    let user = ("tailscale-user-login", LOGIN);
    let host = ("host", HOST);
    let bad: &[&[(&str, &str)]] = &[
        &[host],
        &[user],
        &[host, user, user],
        &[host, host, user],
        &[host, ("tailscale-user-login", "")],
        &[("host", "127.0.0.1:47821"), user],
        &[("host", "device.example.ts.net"), user],
        &[("host", "device.example.ts.net:443"), user],
        &[("host", "device.example.ts.net:8443"), user],
        &[host, user, ("tailscale-funnel-request", "?1")],
        &[host, user, ("sec-fetch-site", "cross-site")],
        &[host, user, ("sec-fetch-site", "same-site")],
        &[("host", "device.example.ts.net.evil.com:8444"), user],
        &[("host", "example.ts.net:8444"), user],
        &[host, user, ("origin", "https://evil.example")],
        &[host, user, ("origin", "null")],
        &[host, user, ("origin", ORIGIN), ("origin", ORIGIN)],
    ];
    for headers in bad {
        for path in ["/", "/app.js", "/api/snapshot"] {
            let request = parts("GET", path, headers);
            assert_eq!(
                status(&shared, request, now).await,
                StatusCode::FORBIDDEN,
                "{headers:?}"
            );
        }
    }
    let absolute = parts("GET", "https://evil.example/", &[host, user]);
    assert_eq!(status(&shared, absolute, now).await, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn the_own_page_and_a_typed_address_may_read() {
    let shared = shared(data());
    for site in ["same-origin", "none"] {
        let request = parts(
            "GET",
            "/",
            &[
                ("host", HOST),
                ("tailscale-user-login", LOGIN),
                ("sec-fetch-site", site),
            ],
        );
        assert_eq!(
            status(&shared, request, Instant::now()).await,
            StatusCode::OK
        );
    }
}

#[tokio::test]
async fn pairing_needs_the_own_page_and_no_body() {
    let shared = shared(data());
    let now = Instant::now();
    let host = ("host", HOST);
    let user = ("tailscale-user-login", LOGIN);
    let origin = ("origin", ORIGIN);
    let argos = ("x-argos", "1");
    for headers in [
        vec![host, user, argos],
        vec![host, user, origin],
        vec![host, user, origin, ("x-argos", "2")],
        vec![
            host,
            user,
            ("origin", "http://device.example.ts.net:8444"),
            argos,
        ],
    ] {
        let request = parts("POST", "/api/pair", &headers);
        assert_eq!(status(&shared, request, now).await, StatusCode::FORBIDDEN);
    }
    for body in [("content-length", "1"), ("transfer-encoding", "chunked")] {
        let request = parts("POST", "/api/pair", &[host, user, origin, argos, body]);
        assert_eq!(status(&shared, request, now).await, StatusCode::BAD_REQUEST);
    }
    assert!(lock(&shared.access).session.is_none());
}

#[tokio::test]
async fn only_the_exact_routes_and_methods_answer() {
    let shared = shared(data());
    let now = Instant::now();
    for path in [
        "/",
        "/app.js",
        "/app.css",
        "/manifest.webmanifest",
        "/icon-192.png",
        "/icon-512.png",
    ] {
        let response = respond(&shared, get(path, ""), now).await;
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        let headers = response.headers();
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert_eq!(headers[header::REFERRER_POLICY], "no-referrer");
        assert_eq!(headers[header::CONTENT_SECURITY_POLICY], CSP);
        assert!(!headers.contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN));
    }
    for path in ["/index.html", "/api", "/api/pair/", "/?a=1", "/../app.js"] {
        assert_eq!(
            status(&shared, get(path, ""), now).await,
            StatusCode::NOT_FOUND,
            "{path}"
        );
    }
    for (method, path) in [
        ("GET", "/api/pair"),
        ("POST", "/api/snapshot"),
        ("OPTIONS", "/api/pair"),
        ("HEAD", "/"),
        ("DELETE", "/app.js"),
    ] {
        let request = parts(
            method,
            path,
            &[("host", HOST), ("tailscale-user-login", LOGIN)],
        );
        assert_eq!(
            status(&shared, request, now).await,
            StatusCode::METHOD_NOT_ALLOWED,
            "{method} {path}"
        );
    }
}

#[tokio::test]
async fn the_six_logos_are_served_and_nothing_else_beside_them() {
    let shared = shared(data());
    let now = Instant::now();
    for name in [
        "claude",
        "codex",
        "copilot",
        "gemini",
        "antigravity",
        "opencode",
    ] {
        let path = format!("/logos/{name}.svg");
        let response = respond(&shared, get(&path, ""), now).await;
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        let headers = response.headers();
        assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert_eq!(headers[header::REFERRER_POLICY], "no-referrer");
        assert_eq!(headers[header::CONTENT_SECURITY_POLICY], CSP);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        assert!(body.starts_with(b"<svg"), "{path}");

        let post = parts(
            "POST",
            &path,
            &[("host", HOST), ("tailscale-user-login", LOGIN)],
        );
        assert_eq!(
            status(&shared, post, now).await,
            StatusCode::METHOD_NOT_ALLOWED
        );
    }
    for path in [
        "/logos",
        "/logos/",
        "/logos/LICENSE",
        "/logos/other.svg",
        "/logos/Claude.svg",
        "/logos/%63laude.svg",
        "/logos/../app.js",
        "/logos/claude.svg?a=1",
    ] {
        assert_eq!(
            status(&shared, get(path, ""), now).await,
            StatusCode::NOT_FOUND,
            "{path}"
        );
    }
}

#[tokio::test]
async fn a_failure_says_nothing_and_revocation_wins_over_a_running_read() {
    let now = Instant::now();
    let failing = shared(Arc::new(|_| Box::pin(async { None })));
    let phone = running(&failing);
    let (cookie, code) = paired(&failing, now).await;
    phone.decide(&code, true, false, now).unwrap();
    let response = respond(&failing, get("/api/snapshot", &cookie), now).await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert!(body.is_empty());

    // The owner turns it off while the data is being read.
    let slot: Arc<Mutex<Option<Arc<Phone>>>> = Arc::default();
    let stopper = Arc::clone(&slot);
    let revoking = shared(Arc::new(move |_| {
        if let Some(phone) = lock(&stopper).as_ref() {
            phone.stop();
        }
        Box::pin(async { Some(b"secret".to_vec()) })
    }));
    let phone = Arc::new(running(&revoking));
    *lock(&slot) = Some(Arc::clone(&phone));
    let (cookie, code) = paired(&revoking, now).await;
    phone.decide(&code, true, false, now).unwrap();
    assert_eq!(
        status(&revoking, get("/api/snapshot", &cookie), now).await,
        StatusCode::UNAUTHORIZED
    );
    assert!(!phone.status(now).enabled);
    assert_eq!(status(&revoking, post(), now).await, StatusCode::FORBIDDEN);
    lock(&slot).take();
}

async fn exchange(mut stream: TcpStream) -> String {
    let request = format!(
        "GET /api/snapshot HTTP/1.1\r\nHost: {HOST}\r\nTailscale-User-Login: {LOGIN}\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    answer
}

#[tokio::test]
async fn stopping_closes_the_port_and_its_connections() {
    let loopback = SocketAddr::from((Ipv4Addr::LOCALHOST, 0));
    let taken = std::net::TcpListener::bind(loopback).unwrap();
    let phone = Phone::default();
    assert_eq!(
        phone.start(taken.local_addr().unwrap(), data()),
        Err(PhoneError::Phone)
    );
    assert!(!phone.status(Instant::now()).enabled);

    let address = taken.local_addr().unwrap();
    drop(taken);
    phone.start(address, data()).unwrap();
    let answer = exchange(TcpStream::connect(address).await.unwrap()).await;
    assert!(answer.starts_with("HTTP/1.1 401"), "{answer}");

    let mut idle = TcpStream::connect(address).await.unwrap();
    idle.write_all(b"GET / HT").await.unwrap();
    sleep(Duration::from_millis(50)).await;
    let _ = phone.revoke().unwrap().await;
    let mut rest = Vec::new();
    let closed = timeout(Duration::from_secs(2), idle.read_to_end(&mut rest)).await;
    assert!(closed.is_ok());
    assert_eq!(rest, [] as [u8; 0]);
    assert!(std::net::TcpListener::bind(address).is_ok());
}

/// One real HTTP/1.1 request, with the headers that the proxy and the own page would send.
async fn http(address: SocketAddr, method: &str, path: &str, extra: &str) -> (u16, String, String) {
    let request = format!(
        "{method} {path} HTTP/1.1\r\nHost: {HOST}\r\nTailscale-User-Login: {LOGIN}\r\n\
         Sec-Fetch-Site: same-origin\r\n{extra}\r\n"
    );
    let mut stream = TcpStream::connect(address).await.unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    timeout(Duration::from_secs(10), stream.read_to_string(&mut answer))
        .await
        .unwrap()
        .unwrap();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    (status, head.to_owned(), body.to_owned())
}

#[tokio::test]
async fn a_phone_pairs_over_http_and_loses_access_after_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let database = storage::Database::open(
        &dir.path().join("argos.sqlite"),
        &dir.path().join("backups"),
        UtcDateTime::now(),
    )
    .await
    .unwrap();
    let reading = database.clone();
    let source: Source = Arc::new(move |share_names| {
        let database = reading.clone();
        Box::pin(async move {
            crate::phone_snapshot::snapshot(&database, false, UtcDateTime::now(), share_names)
                .await
                .ok()
        })
    });
    // A free port that stays the same across the restart.
    let address = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .unwrap()
        .local_addr()
        .unwrap();
    let phone = Phone::default();
    phone.start(address, Arc::clone(&source)).unwrap();

    let own_page = format!("Origin: {ORIGIN}\r\nX-Argos: 1\r\n");
    let (status, head, body) = http(address, "POST", "/api/pair", &own_page).await;
    assert_eq!(status, 200);
    let cookie = head
        .lines()
        .find_map(|line| line.strip_prefix("set-cookie: "))
        .and_then(|value| value.split(';').next())
        .unwrap();
    let cookie = format!("Cookie: {cookie}\r\n");
    let body: serde_json::Value = serde_json::from_str(&body).unwrap();
    let code = body["code"].as_str().unwrap();

    let (status, ..) = http(address, "GET", "/api/snapshot", &cookie).await;
    assert_eq!(status, 202);
    assert_eq!(phone.status(Instant::now()).pending.as_deref(), Some(code));
    phone.decide(code, true, false, Instant::now()).unwrap();
    let (status, _, body) = http(address, "GET", "/api/snapshot", &cookie).await;
    assert_eq!(status, 200);
    assert!(serde_json::from_str::<serde_json::Value>(&body).is_ok());

    let _ = phone.revoke().unwrap().await;
    phone.start(address, source).unwrap();
    let (status, ..) = http(address, "GET", "/api/snapshot", &cookie).await;
    assert_eq!(status, 401);

    let _ = phone.revoke().unwrap().await;
    database.close().await;
}
