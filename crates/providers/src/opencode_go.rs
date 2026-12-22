//! `OpenCode Go`. Contract: <https://opencode.ai/docs/go/>, read on 2026-12-21.

use std::sync::Arc;

use app_core::{
    Account, BoxFuture, Clock, ProviderAdapter, ProviderError, Secret, SecretStore, SyncErrorKind,
    Transport,
};
use core_domain::{
    AccountId, Amount, Amounts, DomainError, Known, ProviderId, QuotaMeasurement, QuotaWindow,
    Reading, Reset, ResetPrecision, Scope, SourceClass, Unit, UnknownReason, Validity, WindowKey,
    WindowKind,
};
use serde::Deserialize;
use time::{Duration, OffsetDateTime, UtcDateTime, format_description::well_known::Rfc3339};

use crate::http::Endpoint;

/// Identifier of `OpenCode Go`.
pub const OPENCODE_GO: &str = "opencode-go";
const URL: &str = "https://opencode.ai/inference/go/v1/usage";
/// Three times the default interval, so that one failed sync does not mark the value as old.
const STALE_AFTER: Duration = Duration::minutes(15);

/// Adapter of `OpenCode Go`. Each account has its own API key.
pub struct OpenCodeGo<S> {
    id: ProviderId,
    endpoint: Endpoint,
    secrets: S,
    clock: Arc<dyn Clock>,
}

#[derive(Deserialize)]
struct Answer {
    usage: Usage,
}

#[derive(Deserialize)]
struct Usage {
    rolling: Option<Meter>,
    weekly: Option<Meter>,
    monthly: Option<Meter>,
}

#[derive(Deserialize)]
struct Meter {
    status: Status,
    percent: f64,
    #[serde(rename = "resetsAt")]
    resets_at: Option<String>,
}

/// Any other value is a change of the contract and must not be guessed.
#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum Status {
    Ok,
    RateLimited,
}

impl<S: SecretStore> OpenCodeGo<S> {
    /// Creates the adapter.
    ///
    /// # Errors
    /// Fails when the web client cannot be prepared.
    pub fn new(secrets: S, clock: Arc<dyn Clock>) -> Result<Self, ProviderError> {
        Self::with_endpoint(secrets, clock, Endpoint::new(URL)?)
    }

    fn with_endpoint(
        secrets: S,
        clock: Arc<dyn Clock>,
        endpoint: Endpoint,
    ) -> Result<Self, ProviderError> {
        let id = ProviderId::new(OPENCODE_GO).map_err(|_| SyncErrorKind::Internal)?;
        Ok(Self {
            id,
            endpoint,
            secrets,
            clock,
        })
    }

    /// Checks a key before it is stored.
    ///
    /// # Errors
    /// Fails when the key is not valid or the provider does not answer as documented.
    pub async fn verify(&self, secret: &Secret) -> Result<(), ProviderError> {
        self.read(secret).await.map(drop)
    }

    async fn read(&self, secret: &Secret) -> Result<Usage, ProviderError> {
        decode(&self.endpoint.get(secret, self.clock.now()).await?)
    }

    fn secret_of(&self, account: &Account) -> Result<Secret, ProviderError> {
        let reference = account.secret_ref.ok_or(SyncErrorKind::AuthExpired)?;
        let secret = self
            .secrets
            .read(reference)
            .map_err(|_| SyncErrorKind::Internal)?;
        Ok(secret.ok_or(SyncErrorKind::AuthExpired)?)
    }
}

impl<S: SecretStore + Send + Sync> ProviderAdapter for OpenCodeGo<S> {
    fn provider_id(&self) -> &ProviderId {
        &self.id
    }

    fn transport(&self) -> Transport {
        Transport::Http
    }

    fn fetch<'a>(
        &'a self,
        account: &'a Account,
    ) -> BoxFuture<'a, Result<Vec<QuotaMeasurement>, ProviderError>> {
        Box::pin(async move {
            let usage = self.read(&self.secret_of(account)?).await?;
            // The amounts are validated here, so a broken rule means an answer with another shape.
            measurements(usage, account.id, self.clock.now())
                .map_err(|_| SyncErrorKind::UnexpectedFormat.into())
        })
    }

    /// There is no session: deleting the key from this computer is enough.
    fn revoke<'a>(&'a self, _: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(async { Ok(()) })
    }
}

fn decode(body: &[u8]) -> Result<Usage, ProviderError> {
    let usage = serde_json::from_slice::<Answer>(body)
        .map_err(|_| SyncErrorKind::UnexpectedFormat)?
        .usage;
    if usage.rolling.is_none() && usage.weekly.is_none() && usage.monthly.is_none() {
        return Err(SyncErrorKind::UnexpectedFormat.into());
    }
    Ok(usage)
}

fn measurements(
    usage: Usage,
    account: AccountId,
    now: UtcDateTime,
) -> Result<Vec<QuotaMeasurement>, DomainError> {
    let windows = [
        (
            "rolling",
            WindowKind::Rolling { minutes: 300 },
            usage.rolling,
        ),
        ("weekly", WindowKind::Weekly, usage.weekly),
        ("monthly", WindowKind::Monthly, usage.monthly),
    ];
    windows
        .into_iter()
        .map(|(key, kind, meter)| measurement(key, kind, meter, account, now))
        .collect()
}

fn measurement(
    key: &str,
    kind: WindowKind,
    meter: Option<Meter>,
    account: AccountId,
    now: UtcDateTime,
) -> Result<QuotaMeasurement, DomainError> {
    let (reading, reset) = match meter {
        None => (
            Known::Unknown(UnknownReason::NotReported),
            Known::Unknown(UnknownReason::NotReported),
        ),
        Some(meter) => {
            // Checked first, so that an impossible percentage is an error with any status.
            let reported = percent_used(Amount::from_f64(meter.percent)?)?;
            // "rate-limited" is documented as "used up", whatever the rounding of the percentage says.
            let reading = if meter.status == Status::RateLimited {
                percent_used(Amount::HUNDRED)?
            } else {
                reported
            };
            // Before the first use, the provider answers "five hours from now", which is not a real reset.
            let not_started = matches!(kind, WindowKind::Rolling { .. })
                && reading.amounts().used == Some(Amount::ZERO);
            let reset = if not_started {
                Known::Unknown(UnknownReason::WindowNotStarted)
            } else {
                parse_reset(meter.resets_at.as_deref())
            };
            (Known::Known(reading), reset)
        }
    };
    let window = QuotaWindow {
        key: WindowKey::new(key)?,
        kind,
        scope: Scope::Product,
        unit: Unit::Percent,
        pool: None,
    };
    let validity = Validity::new(now, now.saturating_add(STALE_AFTER))?;
    QuotaMeasurement::new(
        account,
        window,
        reading,
        reset,
        SourceClass::Official,
        validity,
    )
}

fn percent_used(used: Amount) -> Result<Reading, DomainError> {
    Reading::new(
        Unit::Percent,
        Amounts {
            used: Some(used),
            ..Amounts::default()
        },
    )
}

fn parse_reset(text: Option<&str>) -> Known<Reset> {
    let Some(text) = text else {
        return Known::Unknown(UnknownReason::NotReported);
    };
    match OffsetDateTime::parse(text, &Rfc3339) {
        Ok(at) => Known::Known(Reset {
            at: at.to_utc(),
            precision: ResetPrecision::Exact,
        }),
        Err(_) => Known::Unknown(UnknownReason::ParseFailed),
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::HashMap, sync::Mutex};

    use app_core::{SecretRef, SecretStoreError};
    use core_domain::{Alias, Freshness};
    use time::macros::utc_datetime;

    use super::*;
    use crate::http::tests::{Server, answer, serve, serve_with};

    const NOW: UtcDateTime = utc_datetime!(2026-11-21 12:00);
    /// The example of the documentation.
    const DOCUMENTED: &str = include_str!("../fixtures/opencode-go/documented.json");

    struct FixedClock;

    impl Clock for FixedClock {
        fn now(&self) -> UtcDateTime {
            NOW
        }
    }

    #[derive(Default)]
    struct Memory(Mutex<HashMap<SecretRef, String>>);

    impl SecretStore for Memory {
        fn list(&self) -> Result<Vec<SecretRef>, SecretStoreError> {
            Ok(Vec::new())
        }
        fn write(&self, reference: SecretRef, secret: &Secret) -> Result<(), SecretStoreError> {
            self.0
                .lock()
                .unwrap()
                .insert(reference, secret.expose().to_owned());
            Ok(())
        }
        fn read(&self, reference: SecretRef) -> Result<Option<Secret>, SecretStoreError> {
            Ok(self
                .0
                .lock()
                .unwrap()
                .get(&reference)
                .and_then(|text| Secret::new(text).ok()))
        }
        fn delete(&self, reference: SecretRef) -> Result<(), SecretStoreError> {
            self.0.lock().unwrap().remove(&reference);
            Ok(())
        }
    }

    fn account(secrets: &Memory, key: Option<&str>) -> Account {
        let reference = SecretRef::random();
        if let Some(key) = key {
            secrets
                .write(reference, &Secret::new(key).ok().unwrap())
                .unwrap();
        }
        Account {
            id: AccountId::new(uuid::Uuid::new_v4()),
            provider_id: ProviderId::new(OPENCODE_GO).unwrap(),
            alias: Alias::new("Example").unwrap(),
            color: "teal".into(),
            secret_ref: Some(reference),
            identity_hash: None,
            paused: false,
            created_at: NOW,
        }
    }

    fn adapter(server: &Server, secrets: Memory) -> OpenCodeGo<Memory> {
        OpenCodeGo::with_endpoint(
            secrets,
            Arc::new(FixedClock),
            Endpoint::for_test(&server.address),
        )
        .unwrap()
    }

    fn read(body: &str) -> Result<Vec<QuotaMeasurement>, ProviderError> {
        let id = AccountId::new(uuid::Uuid::nil());
        measurements(decode(body.as_bytes())?, id, NOW)
            .map_err(|_| SyncErrorKind::UnexpectedFormat.into())
    }

    /// Used percentage and reset of each window.
    fn values(list: &[QuotaMeasurement]) -> Vec<(Option<i64>, Known<UtcDateTime>)> {
        let used = |m: &QuotaMeasurement| {
            m.last_reading()
                .known()?
                .amounts()
                .used
                .map(|a| a.micros() / 1_000_000)
        };
        let reset = |m: &QuotaMeasurement| match m.reset() {
            Known::Known(reset) => Known::Known(reset.at),
            Known::Unknown(reason) => Known::Unknown(*reason),
        };
        list.iter().map(|m| (used(m), reset(m))).collect()
    }

    #[test]
    fn the_documented_example_is_understood() {
        let list = read(DOCUMENTED).unwrap();
        let kinds: Vec<_> = list
            .iter()
            .map(|m| (m.window().key.as_str(), m.window().kind))
            .collect();
        assert_eq!(
            kinds,
            [
                ("rolling", WindowKind::Rolling { minutes: 300 }),
                ("weekly", WindowKind::Weekly),
                ("monthly", WindowKind::Monthly)
            ]
        );
        assert_eq!(
            values(&list),
            [
                (Some(30), Known::Known(utc_datetime!(2026-11-21 15:00))),
                (Some(100), Known::Known(utc_datetime!(2026-11-23 00:00))),
                (Some(50), Known::Known(utc_datetime!(2026-12-01 00:00))),
            ]
        );
        assert!(
            list.iter().all(
                |m| m.source() == SourceClass::Official && m.freshness(NOW) == Freshness::Fresh
            )
        );
        assert!(list[1].current(NOW).unwrap().is_exhausted());
    }

    #[test]
    fn an_unused_window_has_no_countdown() {
        let list = read(include_str!("../fixtures/opencode-go/unused.json")).unwrap();
        let values = values(&list);
        assert_eq!(
            values[0],
            (Some(0), Known::Unknown(UnknownReason::WindowNotStarted))
        );
        // Weekly and monthly windows follow the calendar, so their reset is real at 0% too.
        assert_eq!(
            values[1],
            (Some(0), Known::Known(utc_datetime!(2026-11-23 00:00)))
        );
    }

    #[test]
    fn missing_data_is_unknown_and_never_a_number() {
        let list = read(include_str!("../fixtures/opencode-go/partial.json")).unwrap();
        let missing = Known::Unknown(UnknownReason::NotReported);
        assert_eq!(
            values(&list),
            [
                (Some(30), Known::Unknown(UnknownReason::ParseFailed)),
                (None, missing),
                (Some(50), missing),
            ]
        );
    }

    #[test]
    fn a_used_up_limit_is_exhausted_despite_rounding() {
        let list = read(r#"{"usage":{"weekly":{"status":"rate-limited","percent":99}}}"#).unwrap();
        assert!(list[1].last_reading().known().unwrap().is_exhausted());
    }

    #[test]
    fn a_changed_contract_is_an_error() {
        for body in [
            "",
            "<html></html>",
            "[]",
            "{}",
            r#"{"usage":null}"#,
            r#"{"usage":{}}"#,
            r#"{"usage":{"rolling":{"status":"ok"}}}"#,
            r#"{"usage":{"rolling":{"status":"ok","percent":null}}}"#,
            r#"{"usage":{"rolling":{"status":"ok","percent":"30"}}}"#,
            r#"{"usage":{"rolling":{"status":"paused","percent":30}}}"#,
            r#"{"usage":{"rolling":{"status":"ok","percent":101}}}"#,
            r#"{"usage":{"rolling":{"status":"ok","percent":-1}}}"#,
            r#"{"usage":{"rolling":{"status":"rate-limited","percent":300}}}"#,
        ] {
            assert_eq!(
                read(body),
                Err(SyncErrorKind::UnexpectedFormat.into()),
                "{body}"
            );
        }
    }

    #[tokio::test]
    async fn each_account_uses_its_own_key() {
        let server = serve(answer("200 OK", "", DOCUMENTED)).await;
        let secrets = Memory::default();
        let accounts = [
            account(&secrets, Some("key-one")),
            account(&secrets, Some("key-two")),
        ];
        let adapter = adapter(&server, secrets);
        for account in &accounts {
            let list = adapter.fetch(account).await.unwrap();
            assert!(list.iter().all(|m| m.account_id() == account.id));
        }
        let requests = server.requests.lock().unwrap();
        assert!(requests[0].contains("Bearer key-one") && !requests[0].contains("key-two"));
        assert!(requests[1].contains("Bearer key-two") && !requests[1].contains("key-one"));
    }

    #[tokio::test]
    async fn a_revoked_key_does_not_affect_the_other_account() {
        let server = serve_with(|request| {
            let revoked = request.contains("key-revoked");
            let (status, body) = if revoked {
                ("401 Unauthorized", "")
            } else {
                ("200 OK", DOCUMENTED)
            };
            answer(status, "", body).into_bytes()
        })
        .await;
        let secrets = Memory::default();
        let (bad, good) = (
            account(&secrets, Some("key-revoked")),
            account(&secrets, Some("key-good")),
        );
        let adapter = adapter(&server, secrets);
        let (bad, good) = tokio::join!(adapter.fetch(&bad), adapter.fetch(&good));
        assert_eq!(bad.unwrap_err().kind, SyncErrorKind::AuthExpired);
        assert_eq!(good.unwrap().len(), 3);
    }

    #[tokio::test]
    async fn an_account_without_key_sends_nothing() {
        let server = serve(answer("200 OK", "", DOCUMENTED)).await;
        let secrets = Memory::default();
        let account = account(&secrets, None);
        let error = adapter(&server, secrets).fetch(&account).await.unwrap_err();
        assert_eq!(error.kind, SyncErrorKind::AuthExpired);
        assert_eq!(server.requests.lock().unwrap().len(), 0);
    }

    #[tokio::test]
    async fn a_key_is_checked_before_it_is_stored() {
        let key = Secret::new("made-up-key").ok().unwrap();
        let good = serve(answer("200 OK", "", DOCUMENTED)).await;
        assert_eq!(adapter(&good, Memory::default()).verify(&key).await, Ok(()));
        let bad = serve(answer("401 Unauthorized", "", "")).await;
        let error = adapter(&bad, Memory::default())
            .verify(&key)
            .await
            .unwrap_err();
        assert_eq!(error.kind, SyncErrorKind::AuthExpired);
    }

    #[test]
    fn the_real_address_is_allowed() {
        assert!(OpenCodeGo::new(Memory::default(), Arc::new(FixedClock)).is_ok());
    }
}
