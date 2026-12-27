use std::time::Duration;

use app_core::{ProviderError, Secret, SyncErrorKind};
use reqwest::{
    Client, Response, StatusCode, Url,
    header::{ACCEPT, AUTHORIZATION, HeaderValue, RETRY_AFTER},
    redirect::Policy,
};
use time::{OffsetDateTime, UtcDateTime, format_description::well_known::Rfc2822};

/// Every host that the app itself may contact for quota data.
const ALLOWED_HOSTS: [&str; 1] = ["opencode.ai"];
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(15);
/// Far above any known answer; it only stops a broken server.
const MAX_BODY: usize = 64 * 1024;

/// One fixed address of a provider. It is checked once, so a request cannot go anywhere else.
#[derive(Debug, Clone)]
pub(crate) struct Endpoint {
    client: Client,
    url: Url,
}

impl Endpoint {
    /// Prepares an address. Only HTTPS and allowed hosts are accepted.
    pub(crate) fn new(url: &'static str) -> Result<Self, ProviderError> {
        let url = Url::parse(url).map_err(|_| SyncErrorKind::Internal)?;
        let allowed = url
            .host_str()
            .is_some_and(|host| ALLOWED_HOSTS.contains(&host));
        if url.scheme() != "https" || !allowed || url.port().is_some() {
            return Err(SyncErrorKind::Internal.into());
        }
        Self::build(url, true)
    }

    fn build(url: Url, https_only: bool) -> Result<Self, ProviderError> {
        let client = Client::builder()
            .https_only(https_only)
            // A redirect could carry the credential to another place.
            .redirect(Policy::none())
            .referer(false)
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(TOTAL_TIMEOUT)
            .user_agent(concat!("argos/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|_| SyncErrorKind::Internal)?;
        Ok(Self { client, url })
    }

    /// Address of a local test server.
    #[cfg(test)]
    pub(crate) fn for_test(url: &str) -> Self {
        Self::build(Url::parse(url).unwrap(), false).unwrap()
    }

    /// Sends one GET request and returns the body of a successful answer.
    pub(crate) async fn get(
        &self,
        secret: &Secret,
        now: UtcDateTime,
    ) -> Result<Vec<u8>, ProviderError> {
        let mut bearer = HeaderValue::try_from(format!("Bearer {}", secret.expose()))
            .map_err(|_| SyncErrorKind::AuthExpired)?;
        bearer.set_sensitive(true);
        let request = self
            .client
            .get(self.url.clone())
            .header(AUTHORIZATION, bearer);
        let response = request
            .header(ACCEPT, "application/json")
            .send()
            .await
            .map_err(|e| failure(&e))?;
        let status = response.status();
        if status != StatusCode::OK {
            return Err(rejection(status, response.headers().get(RETRY_AFTER), now));
        }
        read_body(response).await
    }
}

async fn read_body(mut response: Response) -> Result<Vec<u8>, ProviderError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| failure(&e))? {
        if body.len() + chunk.len() > MAX_BODY {
            return Err(SyncErrorKind::UnexpectedFormat.into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// Includes a certificate that Windows does not trust: without a safe connection there is no data.
fn failure(error: &reqwest::Error) -> ProviderError {
    if error.is_timeout() {
        SyncErrorKind::Timeout.into()
    } else {
        SyncErrorKind::Offline.into()
    }
}

fn rejection(
    status: StatusCode,
    retry_after: Option<&HeaderValue>,
    now: UtcDateTime,
) -> ProviderError {
    let kind = match status {
        StatusCode::UNAUTHORIZED => SyncErrorKind::AuthExpired,
        StatusCode::FORBIDDEN => SyncErrorKind::NotEntitled,
        StatusCode::TOO_MANY_REQUESTS => SyncErrorKind::RateLimited,
        s if s.is_server_error() => SyncErrorKind::Upstream,
        // Redirects, 404 and the rest mean that the address or the contract changed.
        _ => SyncErrorKind::UnexpectedFormat,
    };
    let retry_after = retry_after
        .and_then(|v| v.to_str().ok())
        .and_then(|text| parse_retry_after(text, now));
    ProviderError { kind, retry_after }
}

/// Seconds or an HTTP date.
fn parse_retry_after(text: &str, now: UtcDateTime) -> Option<time::Duration> {
    let text = text.trim();
    if let Ok(seconds) = text.parse::<u32>() {
        return Some(time::Duration::seconds(seconds.into()));
    }
    let at = OffsetDateTime::parse(text, &Rfc2822).ok()?.to_utc();
    Some(at - now)
}

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::{Arc, Mutex};

    use time::macros::utc_datetime;
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };
    use tokio_rustls::{TlsAcceptor, rustls};

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2026-12-21 12:00);

    pub(crate) fn secret() -> Secret {
        Secret::new("made-up-key").ok().unwrap()
    }

    /// Gives the same answer to every request and keeps what it received.
    pub(crate) struct Server {
        pub(crate) address: String,
        pub(crate) requests: Arc<Mutex<Vec<String>>>,
    }

    pub(crate) async fn serve(answer: impl Into<Vec<u8>>) -> Server {
        let answer = answer.into();
        serve_with(move |_| answer.clone()).await
    }

    /// Chooses the answer from the request.
    pub(crate) async fn serve_with(choose: impl Fn(&str) -> Vec<u8> + Send + 'static) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}/usage", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&requests);
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut buffer = [0; 4096];
                let read = stream.read(&mut buffer).await.unwrap_or(0);
                let request = String::from_utf8_lossy(&buffer[..read]).into_owned();
                let answer = choose(&request);
                seen.lock().unwrap().push(request);
                let _ = stream.write_all(&answer).await;
            }
        });
        Server { address, requests }
    }

    pub(crate) fn answer(status: &str, headers: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n{headers}\r\n{body}",
            body.len()
        )
    }

    async fn error_for(status: &str, headers: &str) -> ProviderError {
        let server = serve(answer(status, headers, "secret details")).await;
        Endpoint::for_test(&server.address)
            .get(&secret(), NOW)
            .await
            .unwrap_err()
    }

    #[test]
    fn only_known_https_hosts_are_accepted() {
        assert!(Endpoint::new("https://opencode.ai/x").is_ok());
        for url in [
            "http://opencode.ai/x",
            "https://opencode.ai.example.com/x",
            "https://example.com/opencode.ai",
            "https://opencode.ai@example.com/x",
            "https://opencode.ai:8443/x",
            "not a url",
        ] {
            assert!(Endpoint::new(url).is_err(), "{url}");
        }
    }

    #[tokio::test]
    async fn the_request_identifies_the_app_and_nothing_else() {
        let server = serve(answer("200 OK", "", "{}")).await;
        let body = Endpoint::for_test(&server.address)
            .get(&secret(), NOW)
            .await
            .unwrap();
        assert_eq!(body, b"{}");
        let request = server.requests.lock().unwrap()[0].to_ascii_lowercase();
        let mut lines: Vec<_> = request
            .lines()
            .filter(|l| !l.is_empty() && !l.starts_with("host:"))
            .collect();
        lines.sort_unstable();
        let agent = format!("user-agent: argos/{}", env!("CARGO_PKG_VERSION"));
        assert_eq!(
            lines,
            [
                "accept: application/json",
                "authorization: bearer made-up-key",
                "get /usage http/1.1",
                &agent
            ]
        );
    }

    #[tokio::test]
    async fn a_redirect_is_not_followed() {
        let target = serve(answer("200 OK", "", "{}")).await;
        let error = error_for("302 Found", &format!("location: {}\r\n", target.address)).await;
        assert_eq!(error.kind, SyncErrorKind::UnexpectedFormat);
        assert_eq!(target.requests.lock().unwrap().len(), 0);
    }

    #[tokio::test]
    async fn every_status_has_a_meaning() {
        use SyncErrorKind::{AuthExpired, NotEntitled, RateLimited, UnexpectedFormat, Upstream};
        for (status, kind) in [
            ("401 Unauthorized", AuthExpired),
            ("403 Forbidden", NotEntitled),
            ("404 Not Found", UnexpectedFormat),
            ("410 Gone", UnexpectedFormat),
            ("204 No Content", UnexpectedFormat),
            ("429 Too Many Requests", RateLimited),
            ("500 Internal Server Error", Upstream),
            ("503 Service Unavailable", Upstream),
        ] {
            assert_eq!(
                error_for(status, "").await,
                ProviderError::from(kind),
                "{status}"
            );
        }
        let limited = error_for("429 Too Many Requests", "retry-after: 120\r\n").await;
        assert_eq!(limited.retry_after, Some(time::Duration::minutes(2)));
    }

    #[test]
    fn retry_after_accepts_both_documented_forms() {
        let parse = |text| parse_retry_after(text, NOW);
        assert_eq!(parse(" 30 "), Some(time::Duration::seconds(30)));
        assert_eq!(
            parse("Mon, 21 Dec 2026 13:00:00 GMT"),
            Some(time::Duration::HOUR)
        );
        assert_eq!(parse("-5"), None);
        assert_eq!(parse("soon"), None);
    }

    #[tokio::test]
    async fn broken_answers_are_errors() {
        let huge = serve(answer("200 OK", "", &"x".repeat(MAX_BODY + 1))).await;
        let error = Endpoint::for_test(&huge.address)
            .get(&secret(), NOW)
            .await
            .unwrap_err();
        assert_eq!(error.kind, SyncErrorKind::UnexpectedFormat);

        let cut =
            serve("HTTP/1.1 200 OK\r\ncontent-length: 50\r\nconnection: close\r\n\r\n{\"usage\"")
                .await;
        assert!(
            Endpoint::for_test(&cut.address)
                .get(&secret(), NOW)
                .await
                .is_err()
        );

        // Nothing listens on this port any more.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);
        let error = Endpoint::for_test(&address)
            .get(&secret(), NOW)
            .await
            .unwrap_err();
        assert!(matches!(
            error.kind,
            SyncErrorKind::Offline | SyncErrorKind::Timeout
        ));
    }

    #[tokio::test]
    async fn an_untrusted_certificate_receives_no_credential() {
        let made = rcgen::generate_simple_self_signed(vec!["localhost".to_owned()]).unwrap();
        let key =
            rustls::pki_types::PrivateKeyDer::try_from(made.signing_key.serialize_der()).unwrap();
        let config = rustls::ServerConfig::builder_with_provider(Arc::new(
            rustls::crypto::aws_lc_rs::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(vec![made.cert.der().clone()], key)
        .unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            // The handshake must fail, so no request can arrive.
            TlsAcceptor::from(Arc::new(config))
                .accept(stream)
                .await
                .is_err()
        });
        let endpoint = Endpoint::for_test(&format!("https://localhost:{port}/"));
        let error = endpoint.get(&secret(), NOW).await.unwrap_err();
        assert_eq!(error.kind, SyncErrorKind::Offline);
        assert!(server.await.unwrap());
    }

    #[test]
    fn the_credential_is_not_printed_with_the_request() {
        let mut value = HeaderValue::from_static("Bearer made-up-key");
        value.set_sensitive(true);
        assert!(!format!("{value:?}").contains("made-up"));
    }
}
