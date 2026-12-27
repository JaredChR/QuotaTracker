use core_domain::QuotaMeasurement;
use time::{Duration, UtcDateTime};

use crate::{SyncErrorKind, SyncStatus};

/// Shortest time between scheduled syncs, whatever the user chooses.
const MIN_INTERVAL: Duration = Duration::minutes(5);
/// Wait after a reset, so that the provider has already applied it.
const AFTER_RESET: Duration = Duration::minutes(1);
const FIRST_RETRY: Duration = Duration::minutes(1);
const LONGEST_RETRY: Duration = Duration::minutes(60);
/// As often as a normal sync of a CLI, so that a connection that comes back is noticed soon.
const LONGEST_OFFLINE: Duration = Duration::minutes(15);
/// A provider cannot stop an account for longer than this, for example by mistake.
const LONGEST_ASKED: Duration = Duration::DAY;
/// From this number of failures on, the account is tried rarely.
const BREAKER_FAILURES: u32 = 5;
const BREAKER_PAUSE: Duration = Duration::minutes(30);
/// Differences up to this size are normal; larger ones mean that the clock was moved back.
const CLOCK_TOLERANCE: Duration = Duration::minutes(5);

/// How an adapter gets its data, which decides how often it may be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Transport {
    /// A light request.
    Http,
    /// An official CLI, slow to start.
    Cli,
}

impl Transport {
    const fn default_interval(self) -> Duration {
        match self {
            Self::Http => Duration::minutes(5),
            Self::Cli => Duration::minutes(15),
        }
    }
}

/// When to sync again after a success: after the interval, or just after the next reset if that comes
/// first. `random` is between 0 and 1 and moves the interval by up to 10% each way.
#[must_use]
pub fn next_after_success(
    now: UtcDateTime,
    transport: Transport,
    chosen: Option<Duration>,
    measurements: &[QuotaMeasurement],
    random: f64,
) -> Option<UtcDateTime> {
    let default = transport.default_interval();
    let interval = chosen.map_or(default, |c| c.max(default)).max(MIN_INTERVAL);
    let regular = now.saturating_add(interval * (0.9 + 0.2 * random));
    measurements
        .iter()
        .filter_map(|m| m.reset().known())
        .filter(|reset| reset.at > now)
        .map(|reset| reset.at.saturating_add(AFTER_RESET))
        .chain([regular])
        .min()
}

/// When to try again after a failure. `None` means that only the user can fix it.
/// `failures` includes the one that just happened.
#[must_use]
pub fn next_after_failure(
    now: UtcDateTime,
    error: SyncErrorKind,
    failures: u32,
    retry_after: Option<Duration>,
    random: f64,
) -> Option<UtcDateTime> {
    use SyncErrorKind::{
        AuthExpired, CliMissing, CliOutdated, Internal, NotEntitled, Offline, RateLimited, Timeout,
        UnexpectedFormat, Upstream,
    };
    let wait = match error {
        AuthExpired | NotEntitled => return None,
        // The answer will not change soon, and insisting could look like abuse. A program can also be missing for a
        // moment, while it is updated, or be too slow when Windows starts.
        UnexpectedFormat | CliMissing | CliOutdated => BREAKER_PAUSE,
        RateLimited | Timeout | Offline | Upstream | Internal => {
            // Without a connection nobody receives the attempts, so there is no provider to protect.
            let offline = error == Offline;
            let slowest = if offline {
                LONGEST_OFFLINE
            } else {
                LONGEST_RETRY
            };
            let exponent = failures.saturating_sub(1).min(10);
            let longest = (FIRST_RETRY * 2_i32.pow(exponent)).min(slowest);
            // Between half and all of it, so that accounts do not retry together and none retries at once.
            let wait = longest * (0.5 + 0.5 * random);
            if failures >= BREAKER_FAILURES && !offline {
                wait.max(BREAKER_PAUSE)
            } else {
                wait
            }
        }
    };
    Some(now.saturating_add(retry_after.map_or(wait, |asked| asked.min(LONGEST_ASKED).max(wait))))
}

/// Whether a scheduled sync should start now.
#[must_use]
pub fn is_due(status: &SyncStatus, now: UtcDateTime) -> bool {
    let Some(last) = status.last_attempt_at else {
        return true;
    };
    let Some(next) = status.next_attempt_at else {
        // Every success has a next time, except those of old versions for an account that is now read alone.
        return status.error.is_none();
    };
    // After the clock moves back, the stored times are in a future that may take long to arrive.
    next <= now || last > now.saturating_add(CLOCK_TOLERANCE)
}

#[cfg(test)]
#[allow(clippy::cast_possible_truncation)] // Whole minutes, for readable expectations.
mod tests {
    use core_domain::{
        AccountId, Known, QuotaWindow, Reset, ResetPrecision, Scope, SourceClass, Unit,
        UnknownReason, Validity, WindowKey, WindowKind,
    };

    use super::*;

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    fn minutes(at: Option<UtcDateTime>) -> f64 {
        (at.unwrap() - NOW).as_seconds_f64() / 60.0
    }

    fn resetting(after: Duration) -> QuotaMeasurement {
        let window = QuotaWindow {
            key: WindowKey::new("w").unwrap(),
            kind: WindowKind::Weekly,
            scope: Scope::Product,
            unit: Unit::Percent,
            pool: None,
        };
        QuotaMeasurement::new(
            AccountId::new(uuid::Uuid::nil()),
            window,
            Known::Unknown(UnknownReason::NotReported),
            Known::Known(Reset {
                at: NOW + after,
                precision: ResetPrecision::Exact,
            }),
            SourceClass::Official,
            Validity::new(NOW, NOW).unwrap(),
        )
        .unwrap()
    }

    #[test]
    fn intervals_respect_the_minimum_and_only_grow() {
        let next = |transport, chosen, random| {
            minutes(next_after_success(NOW, transport, chosen, &[], random))
        };
        let close = |a: f64, b: f64| assert!((a - b).abs() < 0.001, "{a} is not {b}");
        close(next(Transport::Http, None, 0.5), 5.0);
        close(next(Transport::Cli, None, 0.0), 13.5);
        close(next(Transport::Cli, None, 1.0), 16.5);
        close(next(Transport::Cli, Some(Duration::minutes(1)), 0.5), 15.0);
        close(
            next(Transport::Http, Some(Duration::minutes(60)), 0.5),
            60.0,
        );
    }

    #[test]
    fn a_reset_brings_the_sync_forward() {
        let next = |resets: &[QuotaMeasurement]| {
            minutes(next_after_success(NOW, Transport::Cli, None, resets, 0.5))
        };
        assert!((next(&[resetting(Duration::minutes(3))]) - 4.0).abs() < 0.001);
        assert!(
            (next(&[
                resetting(Duration::minutes(300)),
                resetting(-Duration::MINUTE)
            ]) - 15.0)
                .abs()
                < 0.001
        );
    }

    #[test]
    fn retries_slow_down_and_then_pause() {
        let wait = |failures, random| {
            minutes(next_after_failure(
                NOW,
                SyncErrorKind::Timeout,
                failures,
                None,
                random,
            ))
            .round()
        };
        assert_eq!([1, 2, 3, 4].map(|n| wait(n, 1.0) as i64), [1, 2, 4, 8]);
        assert_eq!(
            [5, 6, 7, 1000].map(|n| wait(n, 1.0) as i64),
            [30, 32, 60, 60]
        );
        assert_eq!([3, 5, 1000].map(|n| wait(n, 0.0) as i64), [2, 30, 30]);
        let format = next_after_failure(NOW, SyncErrorKind::UnexpectedFormat, 1, None, 0.0);
        assert!((minutes(format) - 30.0).abs() < 0.001);
    }

    #[test]
    fn a_connection_that_comes_back_is_noticed_soon() {
        for failures in [5, 6, 1000] {
            for random in [0.0, 1.0] {
                let next = next_after_failure(NOW, SyncErrorKind::Offline, failures, None, random);
                assert!(
                    minutes(next) <= 15.0,
                    "{failures} failures: {}",
                    minutes(next)
                );
                assert!(minutes(next) >= 7.0);
            }
        }
    }

    #[test]
    fn the_provider_can_ask_for_more_time_but_not_for_less() {
        let wait = |asked| {
            let next = next_after_failure(NOW, SyncErrorKind::RateLimited, 1, Some(asked), 1.0);
            minutes(next).round() as i64
        };
        assert_eq!(wait(Duration::hours(3)), 180);
        assert_eq!(wait(Duration::ZERO), 1);
        assert_eq!(wait(-Duration::HOUR), 1);
        // An absurd value must not panic or stop the account for years.
        assert_eq!(wait(Duration::MAX), 24 * 60);
    }

    #[test]
    fn some_errors_wait_for_the_user() {
        use SyncErrorKind::{AuthExpired, CliMissing, CliOutdated, NotEntitled};
        for error in [AuthExpired, NotEntitled] {
            assert_eq!(next_after_failure(NOW, error, 1, None, 0.5), None);
        }
        // A program that is being updated comes back alone.
        for error in [CliMissing, CliOutdated] {
            let next = next_after_failure(NOW, error, 1, None, 0.5);
            assert!((minutes(next) - 30.0).abs() < 0.001);
        }
    }

    #[test]
    fn due_accounts() {
        let status = |last: i64, next: Option<i64>| SyncStatus {
            last_attempt_at: Some(NOW + Duration::minutes(last)),
            next_attempt_at: next.map(|n| NOW + Duration::minutes(n)),
            ..SyncStatus::default()
        };
        assert!(is_due(&SyncStatus::default(), NOW));
        assert!(is_due(&status(-15, Some(0)), NOW));
        assert!(!is_due(&status(-1, Some(1)), NOW));
        // Old versions left this after a success, and only the user can fix the second one.
        assert!(is_due(&status(-60, None), NOW));
        let failed = SyncStatus {
            error: Some(SyncErrorKind::AuthExpired),
            ..status(-60, None)
        };
        assert!(!is_due(&failed, NOW));
        assert!(
            is_due(&status(120, Some(135)), NOW),
            "the clock moved back two hours"
        );
    }
}
