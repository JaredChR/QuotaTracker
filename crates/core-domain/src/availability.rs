use std::cmp::Ordering;

use time::UtcDateTime;

use crate::{Amount, Freshness, Known, QuotaMeasurement, Scope, UnknownReason, WindowKey};

/// How much of an account can still be used.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Availability {
    /// Something is left in every window with a known value.
    Available {
        /// Percentage left in the tightest window.
        percent_left: Amount,
    },
    /// At least one window is used up.
    Exhausted,
    /// No window has a usable value.
    Unknown(UnknownReason),
}

/// Availability of an account with the facts needed to explain it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Summary {
    /// The result.
    pub availability: Availability,
    /// The window that decides the result.
    pub window: Option<WindowKey>,
    /// When the deciding window starts again. For an exhausted account, when it is usable again.
    pub resets_at: Option<UtcDateTime>,
    /// Some window has no usable value, so less may be left than shown.
    pub incomplete: bool,
    /// Some value is old.
    pub stale: bool,
}

/// Summarises the windows of one account. The tightest window decides. When limits are split by model
/// group, the best group decides, because the account is still usable through it.
#[must_use]
pub fn summarize(measurements: &[QuotaMeasurement], now: UtcDateTime) -> Summary {
    let mut groups: Vec<&Scope> = Vec::new();
    for m in measurements {
        let scope = &m.window().scope;
        if *scope != Scope::Product && !groups.contains(&scope) {
            groups.push(scope);
        }
    }
    let everything = || summarize_group(measurements.iter(), now);
    groups
        .into_iter()
        .map(|group| {
            let applies = |m: &&QuotaMeasurement| {
                m.window().scope == Scope::Product || m.window().scope == *group
            };
            summarize_group(measurements.iter().filter(applies), now)
        })
        .min_by(rank)
        .unwrap_or_else(everything)
}

fn summarize_group<'a>(
    measurements: impl Iterator<Item = &'a QuotaMeasurement>,
    now: UtcDateTime,
) -> Summary {
    let mut summary = Summary {
        availability: Availability::Unknown(UnknownReason::NeverSynced),
        window: None,
        resets_at: None,
        incomplete: false,
        stale: false,
    };
    for m in measurements {
        summary.stale |= m.freshness(now) == Freshness::Stale;
        let resets_at = m.reset().known().map(|r| r.at);
        let reading = m.current(now);
        let candidate = if reading.is_some_and(crate::Reading::is_exhausted) {
            Availability::Exhausted
        } else if let Some(percent_left) = reading.and_then(crate::Reading::percent_left) {
            Availability::Available { percent_left }
        } else {
            summary.incomplete = true;
            if let (Availability::Unknown(reason), None) =
                (&mut summary.availability, &summary.window)
            {
                *reason = match m.last_reading() {
                    Known::Unknown(cause) => *cause,
                    Known::Known(_) => UnknownReason::NotReported,
                };
            }
            continue;
        };
        if decides(&candidate, resets_at, &summary) {
            summary.availability = candidate;
            summary.window = Some(m.window().key.clone());
            summary.resets_at = resets_at;
        }
    }
    summary
}

/// Whether a window is more restrictive than the ones seen so far.
fn decides(candidate: &Availability, resets_at: Option<UtcDateTime>, so_far: &Summary) -> bool {
    use Availability::{Available, Exhausted, Unknown};
    match (candidate, &so_far.availability) {
        (_, Unknown(_)) | (Exhausted, Available { .. }) => true,
        (Unknown(_), _) | (Available { .. }, Exhausted) => false,
        // Usable again only when the last exhausted window resets; an unknown reset wins.
        (Exhausted, Exhausted) => so_far
            .resets_at
            .is_some_and(|known| resets_at.is_none_or(|new| new > known)),
        (Available { percent_left: new }, Available { percent_left: old }) => new < old,
    }
}

/// Order of accounts inside one provider, best first: available with most left, then nearest reset,
/// then exhausted, then unknown. Accounts of different providers must not be compared.
#[must_use]
pub fn rank(a: &Summary, b: &Summary) -> Ordering {
    let key = |s: &Summary| match s.availability {
        Availability::Available { percent_left } => (0, -percent_left.micros()),
        Availability::Exhausted => (1, 0),
        Availability::Unknown(_) => (2, 0),
    };
    let reset = |s: &Summary| s.resets_at.unwrap_or(UtcDateTime::MAX);
    key(a).cmp(&key(b)).then_with(|| reset(a).cmp(&reset(b)))
}

/// Drops repeated measurements of a shared limit and keeps the most recent one of each.
#[must_use]
pub fn count_shared_once(measurements: Vec<QuotaMeasurement>) -> Vec<QuotaMeasurement> {
    let mut result: Vec<QuotaMeasurement> = Vec::with_capacity(measurements.len());
    for m in measurements {
        let same_limit = |other: &&mut QuotaMeasurement| {
            let (a, b) = (m.window(), other.window());
            a.pool.is_some() && a.pool == b.pool && a.kind == b.kind && a.scope == b.scope
        };
        match result.iter_mut().find(same_limit) {
            Some(kept) if kept.validity().observed_at() < m.validity().observed_at() => *kept = m,
            Some(_) => {}
            None => result.push(m),
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;
    use crate::{
        AccountId, Amounts, PoolId, QuotaWindow, Reading, Reset, ResetPrecision, SourceClass, Unit,
        Validity, WindowKind,
    };

    const NOW: i64 = 1_000;

    fn at(seconds: i64) -> UtcDateTime {
        UtcDateTime::from_unix_timestamp(seconds).unwrap()
    }

    struct Case<'a> {
        key: &'a str,
        used: Option<u32>,
        reset: Option<i64>,
        group: Option<&'a str>,
        pool: Option<&'a str>,
        observed: i64,
    }

    fn case(key: &str, used: Option<u32>, reset: Option<i64>) -> Case<'_> {
        Case {
            key,
            used,
            reset,
            group: None,
            pool: None,
            observed: 900,
        }
    }

    fn build(c: &Case) -> QuotaMeasurement {
        let reading = c
            .used
            .map_or(Known::Unknown(UnknownReason::ParseFailed), |used| {
                let used = Some(Amount::from_f64(used.into()).unwrap());
                Known::Known(
                    Reading::new(
                        Unit::Percent,
                        Amounts {
                            used,
                            ..Amounts::default()
                        },
                    )
                    .unwrap(),
                )
            });
        let reset = c
            .reset
            .map_or(Known::Unknown(UnknownReason::NotReported), |s| {
                Known::Known(Reset {
                    at: at(s),
                    precision: ResetPrecision::Exact,
                })
            });
        let window = QuotaWindow {
            key: WindowKey::new(c.key).unwrap(),
            kind: WindowKind::Weekly,
            scope: c
                .group
                .map_or(Scope::Product, |g| Scope::ModelGroup(g.into())),
            unit: Unit::Percent,
            pool: c.pool.map(|p| PoolId::new(p).unwrap()),
        };
        let validity = Validity::new(at(c.observed), at(c.observed + 600)).unwrap();
        let id = AccountId::new(uuid::Uuid::nil());
        QuotaMeasurement::new(id, window, reading, reset, SourceClass::Official, validity).unwrap()
    }

    fn summary(cases: &[Case]) -> Summary {
        summarize(&cases.iter().map(build).collect::<Vec<_>>(), at(NOW))
    }

    fn left(percent: u32) -> Availability {
        Availability::Available {
            percent_left: Amount::from_f64(percent.into()).unwrap(),
        }
    }

    #[test]
    fn tightest_window_decides_in_any_order() {
        let a = summary(&[
            case("five", Some(32), Some(2000)),
            case("week", Some(59), Some(9000)),
        ]);
        assert_eq!(a.availability, left(41));
        assert_eq!(a.window.as_ref().map(WindowKey::as_str), Some("week"));
        assert_eq!(a.resets_at, Some(at(9000)));
        assert!(!a.incomplete && !a.stale);
        assert_eq!(
            a,
            summary(&[
                case("week", Some(59), Some(9000)),
                case("five", Some(32), Some(2000))
            ])
        );
    }

    #[test]
    fn exhausted_account_returns_with_its_last_reset() {
        let s = summary(&[
            case("week", Some(100), Some(9000)),
            case("five", Some(100), Some(2000)),
            case("month", Some(1), Some(99_000)),
        ]);
        assert_eq!(
            (s.availability, s.resets_at),
            (Availability::Exhausted, Some(at(9000)))
        );
        let unknown = summary(&[case("a", Some(100), None), case("b", Some(100), Some(2000))]);
        assert_eq!(unknown.resets_at, None);
    }

    #[test]
    fn missing_windows_are_admitted() {
        let s = summary(&[case("five", None, None), case("week", Some(10), Some(9000))]);
        assert_eq!(s.availability, left(90));
        assert!(s.incomplete);
        let expired = summary(&[case("five", Some(100), Some(950))]);
        assert_eq!(
            expired.availability,
            Availability::Unknown(UnknownReason::NotReported)
        );
        assert!(expired.incomplete);
        assert_eq!(
            summary(&[]).availability,
            Availability::Unknown(UnknownReason::NeverSynced)
        );
    }

    #[test]
    fn one_exhausted_model_group_does_not_block_the_other() {
        let group = |key, group, used| Case {
            group: Some(group),
            ..case(key, Some(used), Some(9000))
        };
        let split = [group("g", "Gemini", 100), group("c", "Claude", 20)];
        assert_eq!(summary(&split).availability, left(80));
        let blocked = [group("g", "Gemini", 10), case("all", Some(100), Some(9000))];
        assert_eq!(summary(&blocked).availability, Availability::Exhausted);
    }

    #[test]
    fn accounts_are_ranked_best_first() {
        let mut all = [
            summary(&[case("unknown", None, None)]),
            summary(&[case("exhausted-late", Some(100), Some(9000))]),
            summary(&[case("exhausted-soon", Some(100), Some(2000))]),
            summary(&[case("half-late", Some(50), Some(9000))]),
            summary(&[case("half-soon", Some(50), Some(2000))]),
            summary(&[case("most", Some(1), Some(9000))]),
        ];
        all.sort_by(rank);
        let names: Vec<_> = all
            .iter()
            .map(|s| s.window.as_ref().map(WindowKey::as_str))
            .collect();
        let expected = [
            Some("most"),
            Some("half-soon"),
            Some("half-late"),
            Some("exhausted-soon"),
            Some("exhausted-late"),
            None,
        ];
        assert_eq!(names, expected);
    }

    #[test]
    fn shared_limits_count_once_with_the_newest_value() {
        let pooled = |key, used, observed| Case {
            pool: Some("claude"),
            observed,
            ..case(key, Some(used), None)
        };
        let cases = [
            pooled("web", 10, 800),
            pooled("code", 20, 900),
            case("own", Some(30), None),
        ];
        let kept = count_shared_once(cases.iter().map(build).collect());
        let keys: Vec<_> = kept.iter().map(|m| m.window().key.as_str()).collect();
        assert_eq!(keys, ["code", "own"]);
    }

    proptest! {
        #[test]
        fn windows_without_value_never_produce_a_number(
            resets in proptest::collection::vec(proptest::option::of(0_i64..5_000), 0..6),
        ) {
            let cases: Vec<_> = resets.into_iter().map(|reset| case("w", None, reset)).collect();
            let is_unknown = matches!(summary(&cases).availability, Availability::Unknown(_));
            prop_assert!(is_unknown);
        }

        #[test]
        fn summary_never_promises_more_than_any_known_window(
            used in proptest::collection::vec(proptest::option::of(0_u32..=100), 1..6),
        ) {
            let cases: Vec<_> = used.iter().map(|used| case("w", *used, Some(9000))).collect();
            let result = summary(&cases);
            prop_assert_eq!(result.incomplete, used.contains(&None));
            let expected = match used.iter().flatten().max() {
                None => Availability::Unknown(UnknownReason::ParseFailed),
                Some(100) => Availability::Exhausted,
                Some(max) => left(100 - max),
            };
            prop_assert_eq!(result.availability, expected);
        }
    }
}
