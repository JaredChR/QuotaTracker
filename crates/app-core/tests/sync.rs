//! The sync engine over simulated days: the test clock advances only when everything is idle.
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.
#![allow(clippy::unused_async_trait_impl)] // The fakes answer at once.

use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst},
    },
    time::Duration as StdDuration,
};

use app_core::{
    Account, AccountChanges, AccountRepository, Adapters, BoxFuture, Clock, ProviderAdapter,
    ProviderError, ProviderSessions, QuotaRepository, Refusal, StoreError, SyncEngine,
    SyncErrorKind, SyncOutcome, SyncStatus, Transport, Trigger,
};
use core_domain::{AccountId, Alias, ProviderId, QuotaMeasurement};
use time::{Duration, UtcDateTime};
use tokio::time::{Instant, sleep};

const START: UtcDateTime = UtcDateTime::UNIX_EPOCH;
const HOUR: StdDuration = StdDuration::from_secs(3600);

/// Follows the simulated time of Tokio, plus a jump to imitate sleep or a clock change.
#[derive(Clone)]
struct TestClock {
    start: Instant,
    jump: Arc<Mutex<Duration>>,
}

impl TestClock {
    fn new() -> Self {
        Self {
            start: Instant::now(),
            jump: Arc::default(),
        }
    }
}

impl Clock for TestClock {
    fn now(&self) -> UtcDateTime {
        START + Duration::days(1000) + self.start.elapsed() + *self.jump.lock().unwrap()
    }
}

#[derive(Default)]
struct Data {
    accounts: Vec<Account>,
    status: HashMap<AccountId, SyncStatus>,
    prunes: usize,
}

#[derive(Clone, Default)]
struct Store(Arc<Mutex<Data>>);

impl Store {
    fn add(&self, provider: &str) -> AccountId {
        let id = AccountId::new(uuid::Uuid::new_v4());
        self.0.lock().unwrap().accounts.push(Account {
            id,
            provider_id: ProviderId::new(provider).unwrap(),
            alias: Alias::new(provider).unwrap(),
            color: "teal".into(),
            secret_ref: None,
            identity_hash: None,
            paused: false,
            created_at: START,
        });
        id
    }
    fn status(&self, id: AccountId) -> SyncStatus {
        self.0
            .lock()
            .unwrap()
            .status
            .get(&id)
            .copied()
            .unwrap_or_default()
    }
    fn set_paused(&self, id: AccountId) {
        self.0
            .lock()
            .unwrap()
            .accounts
            .iter_mut()
            .find(|a| a.id == id)
            .unwrap()
            .paused = true;
    }
}

impl AccountRepository for Store {
    async fn add_account(&self, _: &Account) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
    async fn get_account(&self, id: AccountId) -> Result<Option<Account>, StoreError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned())
    }
    async fn list_accounts(&self) -> Result<Vec<Account>, StoreError> {
        Ok(self.0.lock().unwrap().accounts.clone())
    }
    async fn update_account(&self, _: AccountId, _: &AccountChanges) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
    async fn set_identity(&self, _: AccountId, _: &str) -> Result<(), StoreError> {
        unreachable!("the engine does not change accounts")
    }

    async fn delete_account(&self, _: AccountId) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
}

impl QuotaRepository for Store {
    async fn record_success(
        &self,
        id: AccountId,
        _: &[QuotaMeasurement],
        at: UtcDateTime,
        next: Option<UtcDateTime>,
    ) -> Result<(), StoreError> {
        let status = SyncStatus {
            last_attempt_at: Some(at),
            last_success_at: Some(at),
            next_attempt_at: next,
            ..SyncStatus::default()
        };
        self.0.lock().unwrap().status.insert(id, status);
        Ok(())
    }
    async fn record_failure(
        &self,
        id: AccountId,
        error: SyncErrorKind,
        at: UtcDateTime,
        next: Option<UtcDateTime>,
    ) -> Result<(), StoreError> {
        let mut data = self.0.lock().unwrap();
        let status = data.status.entry(id).or_default();
        status.last_attempt_at = Some(at);
        status.failure_count += 1;
        status.error = Some(error);
        status.next_attempt_at = next;
        Ok(())
    }
    async fn latest_measurements(&self) -> Result<Vec<QuotaMeasurement>, StoreError> {
        Ok(Vec::new())
    }
    async fn sync_status(&self, id: AccountId) -> Result<SyncStatus, StoreError> {
        Ok(self.status(id))
    }
    async fn sync_statuses(&self) -> Result<HashMap<AccountId, SyncStatus>, StoreError> {
        Ok(self.0.lock().unwrap().status.clone())
    }
    async fn prune_history(&self, _: UtcDateTime) -> Result<u64, StoreError> {
        self.0.lock().unwrap().prunes += 1;
        Ok(0)
    }
}

#[derive(Clone, Copy)]
enum Behaviour {
    Work,
    Fail(SyncErrorKind, Option<Duration>),
    Panic,
    Hang,
}

struct Adapter {
    provider: ProviderId,
    transport: Transport,
    behaviour: Mutex<Behaviour>,
    calls: AtomicUsize,
    working: Arc<AtomicBool>,
    overlapped: AtomicBool,
}

impl Adapter {
    fn new(provider: &str, transport: Transport, behaviour: Behaviour) -> Arc<Self> {
        Arc::new(Self {
            provider: ProviderId::new(provider).unwrap(),
            transport,
            behaviour: Mutex::new(behaviour),
            calls: AtomicUsize::new(0),
            working: Arc::default(),
            overlapped: AtomicBool::new(false),
        })
    }
    fn calls(&self) -> usize {
        self.calls.load(SeqCst)
    }
}

/// Notices when a fetch ends or is dropped.
struct Working(Arc<AtomicBool>);

impl Drop for Working {
    fn drop(&mut self) {
        self.0.store(false, SeqCst);
    }
}

impl ProviderAdapter for Adapter {
    fn provider_id(&self) -> &ProviderId {
        &self.provider
    }
    fn transport(&self) -> Transport {
        self.transport
    }
    fn fetch<'a>(
        &'a self,
        _: &'a Account,
    ) -> BoxFuture<'a, Result<Vec<QuotaMeasurement>, ProviderError>> {
        Box::pin(async move {
            self.calls.fetch_add(1, SeqCst);
            if self.working.swap(true, SeqCst) {
                self.overlapped.store(true, SeqCst);
            }
            let _working = Working(Arc::clone(&self.working));
            sleep(StdDuration::from_secs(3)).await;
            let behaviour = *self.behaviour.lock().unwrap();
            match behaviour {
                Behaviour::Work => Ok(Vec::new()),
                Behaviour::Fail(kind, retry_after) => Err(ProviderError { kind, retry_after }),
                Behaviour::Panic => panic!("defect in an adapter"),
                Behaviour::Hang => std::future::pending().await,
            }
        })
    }
    fn revoke<'a>(&'a self, _: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>> {
        Box::pin(async { Ok(()) })
    }
}

type Engine = Arc<SyncEngine<Store, TestClock>>;

fn engine(store: &Store, clock: &TestClock, adapters: &[&Arc<Adapter>]) -> Engine {
    let adapters = adapters
        .iter()
        .map(|a| Arc::clone(a) as Arc<dyn ProviderAdapter>);
    Arc::new(SyncEngine::new(
        store.clone(),
        clock.clone(),
        Adapters::new(adapters),
        None,
    ))
}

#[tokio::test(start_paused = true)]
async fn simultaneous_requests_share_one_sync() {
    let (store, clock) = (Store::default(), TestClock::new());
    let adapter = Adapter::new("a", Transport::Http, Behaviour::Work);
    let id = store.add("a");
    let engine = engine(&store, &clock, &[&adapter]);
    let results = tokio::join!(
        engine.sync(id, Trigger::Manual),
        engine.sync(id, Trigger::Scheduled),
        engine.sync(id, Trigger::Manual)
    );
    assert_eq!(
        results,
        (
            SyncOutcome::Updated,
            SyncOutcome::Updated,
            SyncOutcome::Updated
        )
    );
    assert_eq!((adapter.calls(), *engine.changes().borrow()), (1, 1));
}

#[tokio::test(start_paused = true)]
async fn the_user_cannot_flood_a_provider() {
    let (store, clock) = (Store::default(), TestClock::new());
    let limited = Behaviour::Fail(SyncErrorKind::RateLimited, Some(Duration::hours(2)));
    let adapter = Adapter::new("a", Transport::Http, limited);
    let id = store.add("a");
    let engine = engine(&store, &clock, &[&adapter]);
    assert_eq!(
        engine.sync(id, Trigger::Manual).await,
        SyncOutcome::Failed(SyncErrorKind::RateLimited)
    );
    assert_eq!(
        engine.sync(id, Trigger::Manual).await,
        SyncOutcome::Refused(Refusal::TooSoon)
    );
    // A new credential is a reason to try at once, but not to ignore what the provider asked.
    engine.end_cooldown(id);
    let refused = engine.sync(id, Trigger::Manual).await;
    assert!(matches!(
        refused,
        SyncOutcome::Refused(Refusal::RateLimited(_))
    ));
    sleep(HOUR).await;
    let until = store.status(id).next_attempt_at.unwrap();
    assert_eq!(
        engine.sync(id, Trigger::Manual).await,
        SyncOutcome::Refused(Refusal::RateLimited(until))
    );
    sleep(HOUR).await;
    *adapter.behaviour.lock().unwrap() = Behaviour::Work;
    assert_eq!(engine.sync(id, Trigger::Manual).await, SyncOutcome::Updated);
    assert_eq!(adapter.calls(), 2);
}

#[tokio::test(start_paused = true)]
async fn refusals_explain_themselves() {
    let (store, clock) = (Store::default(), TestClock::new());
    let (paused, orphan) = (store.add("a"), store.add("unsupported"));
    store.set_paused(paused);
    let adapter = Adapter::new("a", Transport::Http, Behaviour::Work);
    let engine = engine(&store, &clock, &[&adapter]);
    let sync = |id| engine.sync(id, Trigger::Manual);
    assert_eq!(sync(paused).await, SyncOutcome::Refused(Refusal::Paused));
    assert_eq!(sync(orphan).await, SyncOutcome::Refused(Refusal::NoAdapter));
    let missing = AccountId::new(uuid::Uuid::new_v4());
    assert_eq!(sync(missing).await, SyncOutcome::Refused(Refusal::NotFound));
    assert_eq!(*engine.changes().borrow(), 0);
}

#[tokio::test(start_paused = true)]
async fn deleting_an_account_stops_its_sync_first() {
    let (store, clock) = (Store::default(), TestClock::new());
    let adapter = Adapter::new("a", Transport::Cli, Behaviour::Hang);
    let id = store.add("a");
    let engine = engine(&store, &clock, &[&adapter]);
    let running = tokio::spawn({
        let engine = Arc::clone(&engine);
        async move { engine.sync(id, Trigger::Manual).await }
    });
    sleep(StdDuration::from_secs(10)).await;
    assert!(adapter.working.load(SeqCst));
    let account = store.0.lock().unwrap().accounts[0].clone();
    engine.revoke(&account).await.unwrap();
    tokio::task::yield_now().await;
    assert!(!adapter.working.load(SeqCst));
    assert_eq!(running.await.unwrap(), SyncOutcome::Stopped);
    assert_eq!(store.status(id), SyncStatus::default());
}

#[tokio::test(start_paused = true)]
async fn a_dropped_sync_frees_the_account() {
    let (store, clock) = (Store::default(), TestClock::new());
    let adapter = Adapter::new("a", Transport::Cli, Behaviour::Hang);
    let id = store.add("a");
    let engine = engine(&store, &clock, &[&adapter]);
    let limit = StdDuration::from_secs(10);
    assert!(
        tokio::time::timeout(limit, engine.sync(id, Trigger::Manual))
            .await
            .is_err()
    );
    *adapter.behaviour.lock().unwrap() = Behaviour::Work;
    sleep(StdDuration::from_secs(60)).await;
    assert_eq!(engine.sync(id, Trigger::Manual).await, SyncOutcome::Updated);
    assert!(!adapter.overlapped.load(SeqCst));
}

/// One day with every kind of provider. The numbers are the promise of "no aggressive polling".
#[tokio::test(start_paused = true)]
async fn one_day_of_syncs_stays_within_its_limits() {
    use SyncErrorKind::{AuthExpired, Timeout, UnexpectedFormat};
    let (store, clock) = (Store::default(), TestClock::new());
    let cases = [
        ("http", Transport::Http, Behaviour::Work, 255..=325),
        ("cli", Transport::Cli, Behaviour::Work, 85..=108),
        (
            "signed-out",
            Transport::Http,
            Behaviour::Fail(AuthExpired, None),
            1..=1,
        ),
        (
            "changed",
            Transport::Http,
            Behaviour::Fail(UnexpectedFormat, None),
            40..=48,
        ),
        (
            "down",
            Transport::Http,
            Behaviour::Fail(Timeout, None),
            25..=52,
        ),
        (
            "limited",
            Transport::Http,
            Behaviour::Fail(SyncErrorKind::RateLimited, Some(Duration::hours(6))),
            4..=5,
        ),
        ("broken", Transport::Http, Behaviour::Panic, 25..=52),
        ("stuck", Transport::Cli, Behaviour::Hang, 20..=50),
    ];
    let adapters: Vec<_> = cases
        .iter()
        .map(|(name, transport, b, _)| Adapter::new(name, *transport, *b))
        .collect();
    let ids: Vec<_> = cases.iter().map(|(name, ..)| store.add(name)).collect();
    let engine = engine(&store, &clock, &adapters.iter().collect::<Vec<_>>());
    let running = tokio::spawn(Arc::clone(&engine).run());
    sleep(StdDuration::from_mins(24 * 60 - 2)).await;
    running.abort();
    for ((name, _, _, expected), adapter) in cases.iter().zip(&adapters) {
        assert!(
            expected.contains(&adapter.calls()),
            "{name}: {} calls",
            adapter.calls()
        );
        assert!(!adapter.overlapped.load(SeqCst), "{name}");
    }
    assert_eq!(store.status(ids[6]).error, Some(SyncErrorKind::Internal));
    assert_eq!(store.status(ids[7]).error, Some(SyncErrorKind::Timeout));
    assert_eq!(store.0.lock().unwrap().prunes, 1);
}

#[tokio::test(start_paused = true)]
async fn a_restart_does_not_forget_what_the_provider_asked() {
    let (store, clock) = (Store::default(), TestClock::new());
    let limited = Behaviour::Fail(SyncErrorKind::RateLimited, Some(Duration::hours(2)));
    let adapter = Adapter::new("a", Transport::Http, limited);
    store.add("a");
    for _ in 0..3 {
        let running = tokio::spawn(engine(&store, &clock, &[&adapter]).run());
        sleep(StdDuration::from_secs(600)).await;
        running.abort();
    }
    assert_eq!(adapter.calls(), 1);
}

#[tokio::test(start_paused = true)]
async fn sleep_and_clock_changes_are_noticed_within_a_minute() {
    for jump in [Duration::hours(8), -Duration::hours(8)] {
        let (store, clock) = (Store::default(), TestClock::new());
        let adapter = Adapter::new("a", Transport::Cli, Behaviour::Work);
        store.add("a");
        let running = tokio::spawn(engine(&store, &clock, &[&adapter]).run());
        sleep(StdDuration::from_secs(120)).await;
        assert_eq!(adapter.calls(), 1);
        *clock.jump.lock().unwrap() = jump;
        sleep(StdDuration::from_secs(70)).await;
        assert_eq!(adapter.calls(), 2, "{jump}");
        sleep(StdDuration::from_secs(600)).await;
        assert_eq!(adapter.calls(), 2, "{jump}");
        running.abort();
    }
}

#[tokio::test(start_paused = true)]
async fn pausing_discards_queued_syncs_but_allows_manual_sync() {
    let (store, clock) = (Store::default(), TestClock::new());
    let adapters = ["a", "b", "c"].map(|name| Adapter::new(name, Transport::Http, Behaviour::Work));
    let [_, second, third] = ["a", "b", "c"].map(|name| store.add(name));
    let engine = engine(&store, &clock, &adapters.iter().collect::<Vec<_>>());
    let running = tokio::spawn(Arc::clone(&engine).run());
    let calls = || adapters.each_ref().map(|a| a.calls());
    sleep(StdDuration::from_secs(1)).await;
    assert_eq!(calls(), [1, 0, 0]);
    engine.set_paused(true);
    sleep(StdDuration::from_secs(5)).await;
    assert_eq!(calls(), [1, 0, 0]);
    assert_eq!(
        engine.sync(third, Trigger::Scheduled).await,
        SyncOutcome::Refused(Refusal::Paused)
    );
    assert_eq!(
        engine.sync(second, Trigger::Manual).await,
        SyncOutcome::Updated
    );
    engine.set_paused(false);
    sleep(StdDuration::from_secs(5)).await;
    assert_eq!(calls(), [1, 1, 1]);
    running.abort();
}

#[tokio::test(start_paused = true)]
async fn everything_can_be_paused_and_accounts_start_apart() {
    let (store, clock) = (Store::default(), TestClock::new());
    let adapters = ["a", "b", "c"].map(|name| Adapter::new(name, Transport::Http, Behaviour::Work));
    for name in ["a", "b", "c"] {
        store.add(name);
    }
    let engine = engine(&store, &clock, &adapters.iter().collect::<Vec<_>>());
    engine.set_paused(true);
    let running = tokio::spawn(Arc::clone(&engine).run());
    let calls = || adapters.each_ref().map(|a| a.calls());
    sleep(HOUR).await;
    assert_eq!(calls(), [0, 0, 0]);
    engine.set_paused(false);
    sleep(StdDuration::from_secs(1)).await;
    assert_eq!(calls(), [1, 0, 0]);
    sleep(StdDuration::from_secs(2)).await;
    assert_eq!(calls(), [1, 1, 0]);
    sleep(StdDuration::from_secs(2)).await;
    assert_eq!(calls(), [1, 1, 1]);
    running.abort();
}
