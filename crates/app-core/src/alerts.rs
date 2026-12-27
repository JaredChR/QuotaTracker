//! What is worth telling the user, decided only from stored facts.

use core_domain::{AccountId, Freshness, QuotaMeasurement, SourceClass, WindowKey, WindowKind};
use time::{Duration, UtcDateTime};

use crate::{SyncErrorKind, SyncStatus};

/// Percentages of use that can raise an alert.
pub const THRESHOLDS: [u8; 4] = [50, 75, 90, 100];
/// From here on, the reset of a limit is good news.
const LOW: u8 = 90;
/// Failures in a row before it is worth interrupting someone. With the backoff it is about an hour.
const PERSISTENT: u32 = 4;
/// Older news is not news.
const RESET_NEWS: Duration = Duration::hours(12);

/// What the user wants to know about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AlertRules {
    /// Percentages of use, out of [`THRESHOLDS`].
    pub thresholds: Vec<u8>,
    /// Limits that start again after they were almost used up.
    pub resets: bool,
    /// Sessions that ended and errors that do not go away.
    pub problems: bool,
}

/// What happened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AlertKind {
    /// At least this percentage of a limit is used.
    Used(u8),
    /// A limit is almost used up. It is only a mark for [`AlertKind::Reset`] and is never shown.
    Low,
    /// A limit that was almost used up started again.
    Reset,
    /// The user has to sign in again.
    SignedOut,
    /// Syncing keeps failing.
    Failing,
}

impl AlertKind {
    /// Stable identifier for storage.
    #[must_use]
    pub fn to_text(self) -> String {
        match self {
            Self::Used(percent) => format!("used:{percent}"),
            Self::Low => "low".into(),
            Self::Reset => "reset".into(),
            Self::SignedOut => "signed_out".into(),
            Self::Failing => "failing".into(),
        }
    }

    /// Reads the stable identifier.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "low" => Some(Self::Low),
            "reset" => Some(Self::Reset),
            "signed_out" => Some(Self::SignedOut),
            "failing" => Some(Self::Failing),
            _ => {
                let percent = text.strip_prefix("used:")?.parse().ok()?;
                THRESHOLDS.contains(&percent).then_some(Self::Used(percent))
            }
        }
    }
}

/// Something that happened to an account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Alert {
    /// The account.
    pub account_id: AccountId,
    /// The limit, unless it is about the whole account.
    pub window: Option<WindowKey>,
    /// What happened.
    pub kind: AlertKind,
    /// Reset of the period that it belongs to.
    pub cycle_ends_at: Option<UtcDateTime>,
    /// When it was noticed.
    pub raised_at: UtcDateTime,
    /// Whether the user dismissed it.
    pub seen: bool,
    /// Whether the user marked it as read. It stays in the list.
    pub read: bool,
}

impl Alert {
    /// Tells it apart from every other one. The same news of the same period has the same key.
    #[must_use]
    pub fn key(&self) -> String {
        let period = self.cycle_ends_at.unwrap_or(self.raised_at);
        format!(
            "{}/{}/{}/{}",
            self.account_id,
            self.window.as_ref().map_or("", WindowKey::as_str),
            self.kind.to_text(),
            period.unix_timestamp()
        )
    }
}

/// Finds what is new in one account. `previous` has its earlier alerts of the last weeks, so that nothing is
/// told twice in the same period, also after a restart.
///
/// Old or unknown values never raise an alert about use.
#[must_use]
pub fn find_alerts(
    rules: &AlertRules,
    account_id: AccountId,
    measurements: &[QuotaMeasurement],
    status: &SyncStatus,
    previous: &[Alert],
    now: UtcDateTime,
) -> Vec<Alert> {
    let previous: Vec<_> = previous
        .iter()
        .filter(|a| a.account_id == account_id)
        .collect();
    let mut found = Vec::new();
    for m in measurements {
        found.extend(about_use(rules, m, &previous, now));
        if rules.resets {
            found.extend(about_reset(m, &previous, now));
        }
    }
    if rules.problems {
        found.extend(about_problem(account_id, status, &previous, now));
    }
    found
}

fn about_use(
    rules: &AlertRules,
    m: &QuotaMeasurement,
    previous: &[&Alert],
    now: UtcDateTime,
) -> Vec<Alert> {
    let Some(reading) = m.current(now) else {
        return Vec::new();
    };
    if m.freshness(now) != Freshness::Fresh {
        return Vec::new();
    }
    let reached = |percent: u8| {
        if percent == 100 || reading.is_exhausted() {
            return reading.is_exhausted();
        }
        let left = reading.percent_left();
        left.is_some_and(|left| left.micros() <= i64::from(100 - percent) * 1_000_000)
    };
    let cycle = m.reset().known().map(|reset| reset.at);
    let told = |wanted: fn(AlertKind) -> Option<u8>, percent: u8| {
        previous.iter().any(|a| {
            wanted(a.kind).is_some_and(|told| told >= percent)
                && a.window.as_ref() == Some(&m.window().key)
                && same_cycle(a, cycle, length(m.window().kind), now)
        })
    };
    let highest = rules
        .thresholds
        .iter()
        .copied()
        .filter(|t| reached(*t))
        .max();
    let mut found = Vec::new();
    // The user has just typed a manual value and already knows it.
    if let Some(percent) = highest
        && m.source() != SourceClass::Manual
        && !told(
            |kind| match kind {
                AlertKind::Used(percent) => Some(percent),
                _ => None,
            },
            percent,
        )
    {
        found.push(AlertKind::Used(percent));
    }
    if reached(LOW) && !told(|kind| (kind == AlertKind::Low).then_some(LOW), LOW) {
        found.push(AlertKind::Low);
    }
    found
        .into_iter()
        .map(|kind| Alert {
            account_id: m.account_id(),
            window: Some(m.window().key.clone()),
            kind,
            cycle_ends_at: cycle,
            raised_at: now,
            seen: kind == AlertKind::Low,
            read: false,
        })
        .collect()
}

/// A limit whose period ended. Its new value can still be unknown.
fn about_reset(m: &QuotaMeasurement, previous: &[&Alert], now: UtcDateTime) -> Option<Alert> {
    let of_window = |kind| {
        previous
            .iter()
            .filter(move |a| a.kind == kind && a.window.as_ref() == Some(&m.window().key))
    };
    let ended = of_window(AlertKind::Low)
        .filter_map(|a| a.cycle_ends_at)
        .filter(|end| *end <= now && now - *end < RESET_NEWS)
        .max()?;
    let told = of_window(AlertKind::Reset).any(|a| {
        a.cycle_ends_at
            .is_some_and(|end| near(end, ended, length(m.window().kind)))
    });
    (!told).then(|| Alert {
        account_id: m.account_id(),
        window: Some(m.window().key.clone()),
        kind: AlertKind::Reset,
        cycle_ends_at: Some(ended),
        raised_at: now,
        seen: false,
        read: false,
    })
}

/// A problem is told once, until a sync works again.
fn about_problem(
    account_id: AccountId,
    status: &SyncStatus,
    previous: &[&Alert],
    now: UtcDateTime,
) -> Option<Alert> {
    let kind = problem(status)?;
    let told = previous.iter().any(|a| {
        a.kind == kind
            && status
                .last_success_at
                .is_none_or(|success| a.raised_at > success)
    });
    (!told).then_some(Alert {
        account_id,
        window: None,
        kind,
        cycle_ends_at: None,
        raised_at: now,
        seen: false,
        read: false,
    })
}

/// The problem that an account has now, if the user should do something about it.
fn problem(status: &SyncStatus) -> Option<AlertKind> {
    match status.error? {
        SyncErrorKind::AuthExpired => Some(AlertKind::SignedOut),
        // These end by themselves.
        SyncErrorKind::Offline | SyncErrorKind::RateLimited => None,
        _ => (status.failure_count >= PERSISTENT).then_some(AlertKind::Failing),
    }
}

/// Whether an alert still says something true, so that it is worth showing.
#[must_use]
pub fn is_current(alert: &Alert, status: &SyncStatus, now: UtcDateTime) -> bool {
    match alert.kind {
        AlertKind::Low => false,
        AlertKind::Used(_) => match alert.cycle_ends_at {
            Some(end) => now < end,
            None => now - alert.raised_at < Duration::days(1),
        },
        AlertKind::Reset => now - alert.raised_at < Duration::days(1),
        AlertKind::SignedOut | AlertKind::Failing => problem(status) == Some(alert.kind),
    }
}

/// Providers move the reset of one period by some seconds or minutes, so it is not compared exactly.
fn same_cycle(
    alert: &Alert,
    cycle: Option<UtcDateTime>,
    length: Duration,
    now: UtcDateTime,
) -> bool {
    match (alert.cycle_ends_at, cycle) {
        (Some(a), Some(b)) => near(a, b, length),
        _ => now - alert.raised_at < length,
    }
}

fn near(a: UtcDateTime, b: UtcDateTime, length: Duration) -> bool {
    (a - b).abs() < length / 4
}

fn length(kind: WindowKind) -> Duration {
    match kind {
        WindowKind::Rolling { minutes } => Duration::minutes(i64::from(minutes)),
        WindowKind::Weekly | WindowKind::Other => Duration::WEEK,
        WindowKind::Monthly => Duration::days(28),
    }
}

/// Part of the day without notifications, in minutes since the local midnight.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuietHours {
    /// First minute.
    pub from: u16,
    /// First minute that is not quiet. Before `from` when the night is in between.
    pub to: u16,
}

impl QuietHours {
    /// Whether a minute of the day is quiet.
    #[must_use]
    pub const fn contains(self, minute: u16) -> bool {
        if self.from <= self.to {
            self.from <= minute && minute < self.to
        } else {
            self.from <= minute || minute < self.to
        }
    }
}

#[cfg(test)]
mod tests {
    use core_domain::{
        Amount, Amounts, Known, QuotaWindow, Reading, Reset, ResetPrecision, Scope, Unit,
        UnknownReason, Validity,
    };
    use time::macros::utc_datetime;

    use super::*;

    const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);
    const HOUR: Duration = Duration::HOUR;

    fn id() -> AccountId {
        AccountId::new(uuid::Uuid::nil())
    }

    fn rules() -> AlertRules {
        AlertRules {
            thresholds: THRESHOLDS.to_vec(),
            resets: true,
            problems: true,
        }
    }

    fn used(percent: f64, resets_at: Option<UtcDateTime>, at: UtcDateTime) -> QuotaMeasurement {
        measured(percent, resets_at, at, SourceClass::Official)
    }

    fn measured(
        percent: f64,
        resets_at: Option<UtcDateTime>,
        at: UtcDateTime,
        source: SourceClass,
    ) -> QuotaMeasurement {
        let amounts = Amounts {
            used: Some(Amount::from_f64(percent).unwrap()),
            ..Amounts::default()
        };
        QuotaMeasurement::new(
            id(),
            QuotaWindow {
                key: WindowKey::new("x/300").unwrap(),
                kind: WindowKind::Rolling { minutes: 300 },
                scope: Scope::Product,
                unit: Unit::Percent,
                pool: None,
            },
            Known::Known(Reading::new(Unit::Percent, amounts).unwrap()),
            resets_at.map_or(Known::Unknown(UnknownReason::NotReported), |at| {
                Known::Known(Reset {
                    at,
                    precision: ResetPrecision::Exact,
                })
            }),
            source,
            Validity::new(at, at + HOUR).unwrap(),
        )
        .unwrap()
    }

    /// Runs the rules over time and keeps what they say, as the app does.
    struct Story(Vec<Alert>);

    impl Story {
        fn tell(&mut self, m: &QuotaMeasurement, now: UtcDateTime) -> Vec<AlertKind> {
            let all = std::slice::from_ref(m);
            let new = find_alerts(&rules(), id(), all, &SyncStatus::default(), &self.0, now);
            self.0.extend(new.clone());
            let shown = new.into_iter().map(|a| a.kind);
            shown.filter(|kind| *kind != AlertKind::Low).collect()
        }
    }

    #[test]
    fn each_threshold_is_told_once_in_a_period() {
        use AlertKind::{Reset, Used};
        let mut story = Story(Vec::new());
        let end = NOW + HOUR * 4;
        for (minute, percent, expected) in [
            (0, 49.9, vec![]),
            (1, 50.0, vec![Used(50)]),
            (2, 60.0, vec![]),
            // Only the highest one that was passed.
            (3, 92.0, vec![Used(90)]),
            // A correction downwards says nothing new.
            (4, 80.0, vec![]),
            (5, 99.9, vec![]),
            (6, 100.0, vec![Used(100)]),
            (7, 100.0, vec![]),
        ] {
            let now = NOW + Duration::minutes(minute);
            // The reported reset moves a little on each read.
            let m = used(percent, Some(end + Duration::seconds(minute)), now);
            assert_eq!(story.tell(&m, now), expected, "minute {minute}");
        }
        // The period ends. The old value still says 100%, but only the reset is news.
        let later = end + Duration::minutes(1);
        let old = used(100.0, Some(end), later - HOUR);
        assert_eq!(story.tell(&old, later), [Reset]);
        let next = later + Duration::minutes(1);
        let m = used(55.0, Some(end + HOUR * 5), next);
        assert_eq!(story.tell(&m, next), [Used(50)]);
        assert_eq!(story.tell(&m, next), []);
    }

    #[test]
    fn a_reset_is_news_only_after_the_limit_was_almost_used_up() {
        let end = NOW + HOUR;
        let mut story = Story(Vec::new());
        story.tell(&used(80.0, Some(end), NOW), NOW);
        let fresh = |now| used(0.0, Some(end + HOUR * 5), now);
        assert_eq!(story.tell(&fresh(end), end), []);

        let mut story = Story(Vec::new());
        story.tell(&used(91.0, Some(end), NOW), NOW);
        // The computer was off for a day.
        let late = end + Duration::DAY;
        assert_eq!(story.tell(&fresh(late), late), []);
        // The new value arrived before anyone noticed the reset.
        assert_eq!(story.tell(&fresh(end), end), [AlertKind::Reset]);
    }

    #[test]
    fn old_expired_unknown_and_typed_values_say_nothing_about_use() {
        let end = Some(NOW + HOUR * 4);
        let stale = used(95.0, end, NOW - HOUR * 2);
        let expired = used(95.0, Some(NOW - Duration::minutes(1)), NOW - HOUR / 2);
        let typed = measured(95.0, end, NOW, SourceClass::Manual);
        for m in [stale, expired, typed] {
            assert_eq!(Story(Vec::new()).tell(&m, NOW), []);
        }
    }

    #[test]
    fn without_a_reset_the_length_of_the_limit_separates_the_periods() {
        let mut story = Story(Vec::new());
        let at = |hours: i32| {
            let now = NOW + HOUR * hours;
            (used(76.0, None, now), now)
        };
        for (hours, expected) in [(0, 1), (4, 0), (5, 1)] {
            let (m, now) = at(hours);
            assert_eq!(story.tell(&m, now).len(), expected, "{hours}");
        }
    }

    #[test]
    fn a_problem_is_told_once_until_a_sync_works() {
        let status = |error, failure_count, last_success_at| SyncStatus {
            error: Some(error),
            failure_count,
            last_success_at,
            ..SyncStatus::default()
        };
        let find = |status: &SyncStatus, previous: &[Alert], now| {
            find_alerts(&rules(), id(), &[], status, previous, now)
        };
        let out = status(SyncErrorKind::AuthExpired, 1, None);
        let first = find(&out, &[], NOW);
        assert_eq!(first[0].kind, AlertKind::SignedOut);
        assert_eq!(find(&out, &first, NOW + HOUR), []);
        assert!(is_current(&first[0], &out, NOW));
        assert!(!is_current(&first[0], &SyncStatus::default(), NOW));
        // It worked for a while and the session ended again.
        let again = status(SyncErrorKind::AuthExpired, 1, Some(NOW + HOUR));
        assert_eq!(find(&again, &first, NOW + HOUR * 2).len(), 1);

        for (error, count, expected) in [
            (SyncErrorKind::Upstream, 3, 0),
            (SyncErrorKind::Upstream, 4, 1),
            (SyncErrorKind::Offline, 50, 0),
            (SyncErrorKind::RateLimited, 50, 0),
        ] {
            assert_eq!(find(&status(error, count, None), &[], NOW).len(), expected);
        }
    }

    #[test]
    fn what_is_turned_off_is_not_told() {
        let quiet = AlertRules {
            thresholds: vec![75],
            resets: false,
            problems: false,
        };
        let status = SyncStatus {
            error: Some(SyncErrorKind::AuthExpired),
            ..SyncStatus::default()
        };
        let m = [used(99.0, Some(NOW + HOUR), NOW)];
        let found = find_alerts(&quiet, id(), &m, &status, &[], NOW);
        let kinds: Vec<_> = found.iter().map(|a| a.kind).collect();
        assert_eq!(kinds, [AlertKind::Used(75), AlertKind::Low]);
        assert!(!is_current(&found[1], &status, NOW));
        assert_eq!(
            find_alerts(&quiet, id(), &m, &status, &found, NOW + HOUR),
            []
        );
    }

    #[test]
    fn quiet_hours_can_cross_midnight() {
        let night = QuietHours {
            from: 1320,
            to: 480,
        };
        assert!([1320, 1439, 0, 479].iter().all(|m| night.contains(*m)));
        assert!([480, 720, 1319].iter().all(|m| !night.contains(*m)));
        let noon = QuietHours { from: 720, to: 780 };
        assert!(noon.contains(720) && !noon.contains(780) && !noon.contains(0));
        assert!(!QuietHours { from: 5, to: 5 }.contains(5));
    }

    #[test]
    fn kinds_round_trip() {
        use AlertKind::{Failing, Low, Reset, SignedOut, Used};
        for kind in [Used(50), Used(100), Low, Reset, SignedOut, Failing] {
            assert_eq!(AlertKind::parse(&kind.to_text()), Some(kind));
        }
        assert_eq!(AlertKind::parse("used:51"), None);
        assert_eq!(AlertKind::parse("other"), None);
    }
}
