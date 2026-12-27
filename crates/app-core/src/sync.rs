use std::{
    collections::HashMap,
    fmt,
    future::Future,
    pin::Pin,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use core_domain::{AccountId, ProviderId, QuotaMeasurement};
use time::{Duration, UtcDateTime};
use tokio::{
    sync::{Notify, watch},
    task::{JoinHandle, JoinSet},
    time::{Instant, sleep, timeout},
};
use uuid::Uuid;

use crate::{
    Account, AccountRepository, ProviderSessions, QuotaRepository, RevokeError, StoreError,
    SyncErrorKind, Transport,
    schedule::{is_due, next_after_failure, next_after_success},
};

type StdDuration = std::time::Duration;

/// Shortest time between two syncs of one account, even if the user insists.
const COOLDOWN: StdDuration = StdDuration::from_secs(30);
/// Last resort if an adapter ignores its own deadline. It includes waiting for other CLIs.
const ADAPTER_DEADLINE: StdDuration = StdDuration::from_secs(300);
/// The schedule is read again at least this often, which covers sleep and clock changes.
const LONGEST_SLEEP: StdDuration = StdDuration::from_secs(60);
/// Separation between accounts that are due together, for example when the app starts.
const STAGGER: StdDuration = StdDuration::from_secs(2);
const RETENTION: Duration = Duration::days(90);

/// A future that can be stored behind `dyn`.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// A provider could not give its data.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the provider failed: {}", .kind.as_str())]
pub struct ProviderError {
    /// Cause.
    pub kind: SyncErrorKind,
    /// How long the provider asked to wait.
    pub retry_after: Option<Duration>,
}

impl From<SyncErrorKind> for ProviderError {
    fn from(kind: SyncErrorKind) -> Self {
        Self {
            kind,
            retry_after: None,
        }
    }
}

/// Reads the quota of one provider.
pub trait ProviderAdapter: Send + Sync {
    /// Provider that this adapter serves.
    fn provider_id(&self) -> &ProviderId;
    /// How the data arrives.
    fn transport(&self) -> Transport;
    /// Reads every window of an account. Dropping the future must stop the work.
    fn fetch<'a>(
        &'a self,
        account: &'a Account,
    ) -> BoxFuture<'a, Result<Vec<QuotaMeasurement>, ProviderError>>;
    /// Closes the session through the official mechanism. Must succeed when there is none.
    fn revoke<'a>(&'a self, account: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>>;
}

/// Current time. A trait so that tests control it.
pub trait Clock: Send + Sync {
    /// The current instant.
    fn now(&self) -> UtcDateTime;
}

/// The clock of the computer.
#[derive(Debug, Clone, Copy, Default)]
pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> UtcDateTime {
        UtcDateTime::now()
    }
}

/// The installed adapters, by provider.
#[derive(Clone, Default)]
pub struct Adapters(HashMap<ProviderId, Arc<dyn ProviderAdapter>>);

impl Adapters {
    /// Registers each adapter under its provider.
    #[must_use]
    pub fn new(adapters: impl IntoIterator<Item = Arc<dyn ProviderAdapter>>) -> Self {
        Self(
            adapters
                .into_iter()
                .map(|a| (a.provider_id().clone(), a))
                .collect(),
        )
    }
}

impl fmt::Debug for Adapters {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_set().entries(self.0.keys()).finish()
    }
}

/// Who asks for a sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    /// The user.
    Manual,
    /// The engine.
    Scheduled,
}

/// Why a sync did not start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The account does not exist.
    NotFound,
    /// The account is paused.
    Paused,
    /// No adapter serves this provider.
    NoAdapter,
    /// The previous sync was a moment ago.
    TooSoon,
    /// The provider asked to wait until this instant.
    RateLimited(UtcDateTime),
}

/// How a sync ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncOutcome {
    /// New data was stored.
    Updated,
    /// It failed. The last data stays.
    Failed(SyncErrorKind),
    /// It did not start.
    Refused(Refusal),
    /// It was stopped, for example to delete the account.
    Stopped,
}

struct Running {
    result: watch::Receiver<Option<SyncOutcome>>,
    stop: watch::Sender<bool>,
}

/// Keeps every account up to date without overloading any provider.
pub struct SyncEngine<R, C> {
    store: R,
    clock: C,
    adapters: Adapters,
    interval: Option<Duration>,
    random: fn() -> f64,
    running: Mutex<HashMap<AccountId, Running>>,
    started: Mutex<HashMap<AccountId, Instant>>,
    paused: watch::Sender<bool>,
    wake: Notify,
    changes: watch::Sender<u64>,
}

impl<R, C> SyncEngine<R, C>
where
    R: AccountRepository + QuotaRepository + Send + Sync + 'static,
    C: Clock + 'static,
{
    /// Creates an engine. `interval` can only make scheduled syncs less frequent than the default.
    #[must_use]
    pub fn new(store: R, clock: C, adapters: Adapters, interval: Option<Duration>) -> Self {
        Self {
            store,
            clock,
            adapters,
            interval,
            random: random_fraction,
            running: Mutex::default(),
            started: Mutex::default(),
            paused: watch::Sender::new(false),
            wake: Notify::new(),
            changes: watch::Sender::new(0),
        }
    }

    /// A number that grows each time stored data changes.
    #[must_use]
    pub fn changes(&self) -> watch::Receiver<u64> {
        self.changes.subscribe()
    }

    /// Pauses or resumes every scheduled sync.
    pub fn set_paused(&self, paused: bool) {
        if self.paused.send_if_modified(|value| {
            let changed = *value != paused;
            *value = paused;
            changed
        }) {
            self.wake.notify_one();
        }
    }

    /// The effective state, including a precautionary pause if settings could not be read.
    #[must_use]
    pub fn is_paused(&self) -> bool {
        *self.paused.borrow()
    }

    /// Reads the schedule again, for example after an account was added.
    pub fn wake(&self) {
        self.wake.notify_one();
    }

    /// Lets an account sync again at once, for example with a new credential.
    pub fn end_cooldown(&self, id: AccountId) {
        lock(&self.started).remove(&id);
    }

    /// Syncs one account. If a sync is already running, waits for it and returns its result.
    pub async fn sync(&self, id: AccountId, trigger: Trigger) -> SyncOutcome {
        let (result, waiting) = watch::channel(None);
        let (stop, stopped) = watch::channel(false);
        let current = {
            let mut running = lock(&self.running);
            let current = running.get(&id).map(|r| r.result.clone());
            if current.is_none() {
                running.insert(
                    id,
                    Running {
                        result: waiting,
                        stop,
                    },
                );
            }
            current
        };
        if let Some(mut current) = current {
            return current
                .wait_for(Option::is_some)
                .await
                .ok()
                .and_then(|r| *r)
                .unwrap_or(SyncOutcome::Stopped);
        }
        let turn = Turn {
            running: &self.running,
            id,
        };
        let outcome = self.attempt(id, trigger, stopped).await;
        // Leave first: whoever asks from now on gets a new sync and not this result.
        drop(turn);
        result.send_replace(Some(outcome));
        if matches!(outcome, SyncOutcome::Updated | SyncOutcome::Failed(_)) {
            self.changes.send_modify(|n| *n = n.wrapping_add(1));
            self.wake.notify_one();
        }
        outcome
    }

    /// Stops the running sync of an account and waits until it ended.
    pub async fn stop(&self, id: AccountId) {
        let result = lock(&self.running).get(&id).map(|r| {
            r.stop.send_replace(true);
            r.result.clone()
        });
        if let Some(mut result) = result {
            // An error means that the sync was dropped, so it ended too.
            let _ = result.wait_for(Option::is_some).await;
        }
    }

    async fn attempt(
        &self,
        id: AccountId,
        trigger: Trigger,
        mut stopped: watch::Receiver<bool>,
    ) -> SyncOutcome {
        let pause = self.paused.subscribe();
        let (account, adapter, failures) = match self.check(id, trigger).await {
            Ok(ready) => ready,
            Err(outcome) => return outcome,
        };
        // Reading the account and status yielded to other tasks. A pause invalidates this
        // scheduled attempt even if the user has already resumed.
        if trigger == Trigger::Scheduled && (*pause.borrow() || pause.has_changed().unwrap_or(true))
        {
            return SyncOutcome::Refused(Refusal::Paused);
        }
        lock(&self.started).insert(id, Instant::now());
        let transport = adapter.transport();
        // A task of its own turns a panic of the adapter into an error of this account only.
        let mut task = AbortOnDrop(tokio::spawn(async move { adapter.fetch(&account).await }));
        let result = tokio::select! {
            biased;
            _ = stopped.wait_for(|stop| *stop) => return SyncOutcome::Stopped,
            result = timeout(ADAPTER_DEADLINE, &mut task.0) => match result {
                Ok(Ok(result)) => result,
                Ok(Err(_)) => Err(SyncErrorKind::Internal.into()),
                Err(_) => Err(SyncErrorKind::Timeout.into()),
            },
        };
        let now = self.clock.now();
        let error = match result {
            Ok(measurements) => {
                let next = next_after_success(
                    now,
                    transport,
                    self.interval,
                    &measurements,
                    (self.random)(),
                );
                match self
                    .store
                    .record_success(id, &measurements, now, next)
                    .await
                {
                    Ok(()) => return SyncOutcome::Updated,
                    Err(StoreError::NotFound) => return SyncOutcome::Refused(Refusal::NotFound),
                    Err(_) => SyncErrorKind::Internal.into(),
                }
            }
            Err(error) => error,
        };
        let failures = failures.saturating_add(1);
        let next = next_after_failure(
            now,
            error.kind,
            failures,
            error.retry_after,
            (self.random)(),
        );
        // If this fails too, the cooldown keeps the account from being tried in a loop.
        let _ = self.store.record_failure(id, error.kind, now, next).await;
        SyncOutcome::Failed(error.kind)
    }

    async fn check(
        &self,
        id: AccountId,
        trigger: Trigger,
    ) -> Result<(Account, Arc<dyn ProviderAdapter>, u32), SyncOutcome> {
        let internal = |_| SyncOutcome::Failed(SyncErrorKind::Internal);
        let refuse = |refusal| Err(SyncOutcome::Refused(refusal));
        if lock(&self.started)
            .get(&id)
            .is_some_and(|at| at.elapsed() < COOLDOWN)
        {
            return refuse(Refusal::TooSoon);
        }
        let Some(account) = self.store.get_account(id).await.map_err(internal)? else {
            return refuse(Refusal::NotFound);
        };
        if account.paused {
            return refuse(Refusal::Paused);
        }
        let Some(adapter) = self.adapters.0.get(&account.provider_id) else {
            return refuse(Refusal::NoAdapter);
        };
        let status = self.store.sync_status(id).await.map_err(internal)?;
        let limited =
            trigger == Trigger::Manual && status.error == Some(SyncErrorKind::RateLimited);
        match status.next_attempt_at {
            Some(next) if limited && next > self.clock.now() => {
                return refuse(Refusal::RateLimited(next));
            }
            _ => {}
        }
        Ok((account, Arc::clone(adapter), status.failure_count))
    }

    /// Keeps the schedule until the task that runs it is aborted, which also stops running syncs.
    pub async fn run(self: Arc<Self>) {
        let mut tasks = JoinSet::new();
        let mut pruned_at: Option<UtcDateTime> = None;
        loop {
            while tasks.try_join_next().is_some() {}
            let now = self.clock.now();
            if pruned_at.is_none_or(|at| (now - at).abs() >= Duration::DAY) {
                // Not urgent: a failure is tried again tomorrow.
                let _ = self
                    .store
                    .prune_history(now.saturating_sub(RETENTION))
                    .await;
                pruned_at = Some(now);
            }
            let wait = self.start_due(now, &mut tasks).await;
            tokio::select! {
                () = sleep(wait) => {}
                () = self.wake.notified() => {}
            }
        }
    }

    /// Starts what is due and returns how long to sleep.
    async fn start_due(self: &Arc<Self>, now: UtcDateTime, tasks: &mut JoinSet<()>) -> StdDuration {
        let mut wait = LONGEST_SLEEP;
        let pause = self.paused.subscribe();
        if *pause.borrow() {
            return wait;
        }
        let mut delay = StdDuration::ZERO;
        let Ok(statuses) = self.store.sync_statuses().await else {
            return wait;
        };
        for account in self.store.list_accounts().await.unwrap_or_default() {
            let scheduled = self.adapters.0.contains_key(&account.provider_id);
            if account.paused || !scheduled || self.is_busy(account.id) {
                continue;
            }
            // check() reads the individual state again before contacting a provider.
            let status = statuses.get(&account.id).copied().unwrap_or_default();
            if is_due(&status, now) {
                let engine = Arc::clone(self);
                let mut paused = pause.clone();
                tasks.spawn(async move {
                    // Drop the old queue on pause. Resuming builds a new one from current data.
                    tokio::select! {
                        biased;
                        _ = paused.changed() => return,
                        () = sleep(delay) => {}
                    }
                    engine.sync(account.id, Trigger::Scheduled).await;
                });
                delay += STAGGER;
            } else if let Some(next) = status.next_attempt_at {
                let left = StdDuration::try_from(next - now).unwrap_or_default();
                wait = wait.min(left.max(StdDuration::from_secs(1)));
            }
        }
        wait
    }

    /// Running, or started so recently that a new sync would be refused.
    fn is_busy(&self, id: AccountId) -> bool {
        lock(&self.running).contains_key(&id)
            || lock(&self.started)
                .get(&id)
                .is_some_and(|at| at.elapsed() < COOLDOWN)
    }
}

impl<R, C> ProviderSessions for Arc<SyncEngine<R, C>>
where
    R: AccountRepository + QuotaRepository + Send + Sync + 'static,
    C: Clock + 'static,
{
    async fn revoke(&self, account: &Account) -> Result<(), RevokeError> {
        self.stop(account.id).await;
        let adapter = self
            .adapters
            .0
            .get(&account.provider_id)
            .ok_or(RevokeError)?;
        adapter.revoke(account).await.map_err(|_| RevokeError)
    }
}

/// Frees the account when a sync ends, also if its future is dropped.
struct Turn<'a> {
    running: &'a Mutex<HashMap<AccountId, Running>>,
    id: AccountId,
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        lock(self.running).remove(&self.id);
    }
}

struct AbortOnDrop<T>(JoinHandle<T>);

impl<T> Drop for AbortOnDrop<T> {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// The maps stay consistent after any panic, so a poisoned lock is still usable.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// From 0 to 1. It only spreads requests over time, so its quality does not matter.
fn random_fraction() -> f64 {
    let [a, b, c, d, ..] = Uuid::new_v4().into_bytes();
    f64::from(u32::from_be_bytes([a, b, c, d])) / f64::from(u32::MAX)
}
