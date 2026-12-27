//! What the recorded values say about the past, and carefully about the near future.

use std::collections::BTreeMap;

use core_domain::{AccountId, Amount, WindowKey, WindowKind};
use time::{Date, Duration, Month, UtcDateTime};

/// The highest use of one limit in one day.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DailyUse {
    /// Account of the limit.
    pub account_id: AccountId,
    /// The limit.
    pub window: WindowKey,
    /// The day, in UTC.
    pub day: Date,
    /// Highest percentage used. `None` when the size of the limit is not known.
    pub used: Option<Amount>,
    /// How many times the limit was used up.
    pub exhausted: u32,
}

/// A percentage that was observed during some time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sample {
    /// First time that this value was observed.
    pub from: UtcDateTime,
    /// Last time that this value was observed.
    pub to: UtcDateTime,
    /// Percentage used.
    pub used: Amount,
    /// When the limit starts again, if it is known.
    pub resets_at: Option<UtcDateTime>,
}

/// What happens to a limit if the use goes on as in the current period.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Projection {
    /// There are not enough recent values to say something.
    Unknown,
    /// It starts again before it is used up.
    Lasts {
        /// Percentage that is left then, at the fastest rate. `None` without a known reset.
        left: Option<Amount>,
    },
    /// It can be used up before it starts again.
    RunsOut {
        /// At the fastest rate.
        from: UtcDateTime,
        /// At the slowest rate. `None` when that rate does not use it up in time.
        to: Option<UtcDateTime>,
    },
}

/// Values older than this say nothing about the current rate.
const RECENT: Duration = Duration::hours(3);
/// Shorter observations are mostly noise.
const SHORTEST: Duration = Duration::minutes(30);
/// How many times the observed period can be extended into the future.
const REACH: i32 = 10;
/// Providers round to whole points, so each difference can be wrong by this much.
const ROUNDING: i64 = 500_000;
/// Use between two values that are further apart cannot be given to an hour.
const HOUR_GAP: Duration = Duration::hours(1);

/// The rate of a long limit covers at least a day, because nobody works at night.
const DAY: Duration = Duration::days(1);

/// When the period that ends at a moment began. `None` when the length of the limit is not known.
fn period_start(kind: WindowKind, end: UtcDateTime) -> Option<UtcDateTime> {
    let length = match kind {
        WindowKind::Rolling { minutes } => Duration::minutes(minutes.into()),
        WindowKind::Weekly => Duration::days(7),
        WindowKind::Monthly => {
            let (year, month) = match end.month() {
                Month::January => (end.year() - 1, Month::December),
                month => (end.year(), month.previous()),
            };
            Duration::days(month.length(year).into())
        }
        WindowKind::Other => return None,
    };
    end.checked_sub(length)
}

/// Extends the use of the current period. It takes the rate of the whole period and the rate of its last part, so
/// that the distance between both shows how uncertain the result is. `samples` are oldest first.
///
/// A period starts with nothing used. When its start is known, the whole of it counts, also what was used before the
/// first sample.
#[must_use]
pub fn project(samples: &[Sample], kind: WindowKind, now: UtcDateTime) -> Projection {
    let (earlier, current) = split_period(samples);
    let start = current
        .first()
        .zip(current.last().and_then(|s| s.resets_at))
        .and_then(|(first, end)| period_start(kind, end).filter(|start| *start < first.from))
        // It started again before its time, so the real start is not known.
        .filter(|start| earlier.last().is_none_or(|s| s.to <= *start))
        .map(|start| Sample {
            from: start,
            to: start,
            used: Amount::ZERO,
            resets_at: None,
        });
    let period: Vec<Sample> = start.into_iter().chain(current.iter().copied()).collect();
    let (Some(first), Some(last)) = (period.first(), period.last()) else {
        return Projection::Unknown;
    };
    let left = Amount::HUNDRED.saturating_sub(last.used).micros();
    let seen = last.to - first.from;
    if left == 0
        || now - last.to > RECENT
        || seen < SHORTEST
        || last.resets_at.is_some_and(|at| at <= now)
    {
        return Projection::Unknown;
    }
    let long = matches!(kind, WindowKind::Weekly | WindowKind::Monthly);
    let part = if long && seen >= DAY * 2 {
        DAY.max(seen / 3)
    } else {
        seen / 3
    };
    let recent_start = last.to - part;
    let recent = period
        .iter()
        .rev()
        .find(|s| s.from <= recent_start)
        .unwrap_or(first);
    // Time until nothing is left, at the fast and at the slow end of the rounding.
    let time_left = |since: &Sample, elapsed: Duration| {
        let used = last.used.micros() - since.used.micros();
        let at = |used: i64| {
            let seconds = i128::from(left) * i128::from(elapsed.whole_seconds()) / i128::from(used);
            i64::try_from(seconds).ok().map(Duration::seconds)
        };
        match used {
            i64::MIN..=0 => (None, None),
            1..=ROUNDING => (at(used + ROUNDING), None),
            _ => (at(used + ROUNDING), at(used - ROUNDING)),
        }
    };
    let (whole, last_third) = (
        time_left(first, seen),
        time_left(recent, last.to - recent.to.min(recent_start)),
    );
    let fast = [whole.0, last_third.0].into_iter().flatten().min();
    let slow = whole.1.zip(last_third.1).map(|(a, b)| a.max(b));

    let period_left = last.resets_at.map(|at| at - last.to);
    let Some(horizon) = [fast, period_left].into_iter().flatten().min() else {
        return Projection::Unknown;
    };
    if horizon > seen * REACH {
        return Projection::Unknown;
    }
    let in_time = |after: &Duration| period_left.is_none_or(|reset| *after < reset);
    let moment = |after: Duration| last.to.checked_add(after);
    match fast.filter(in_time).and_then(moment) {
        Some(from) => Projection::RunsOut {
            from: from.max(now),
            to: slow.filter(in_time).and_then(moment).map(|to| to.max(now)),
        },
        None => Projection::Lasts {
            left: period_left.map(|rest| {
                // The part of what is left now that is used until then.
                let used = fast.map_or(0, |fast| {
                    let part = i128::from(left) * i128::from(rest.whole_seconds())
                        / i128::from(fast.whole_seconds().max(1));
                    i64::try_from(part).unwrap_or(left)
                });
                Amount::from_micros((left - used).max(0)).unwrap_or(Amount::ZERO)
            }),
        },
    }
}

/// The samples before and since the limit last started again.
fn split_period(samples: &[Sample]) -> (&[Sample], &[Sample]) {
    let start = samples
        .windows(2)
        .rposition(|pair| started_again(&pair[0], &pair[1]))
        .map_or(0, |index| index + 1);
    samples.split_at(start)
}

fn started_again(before: &Sample, after: &Sample) -> bool {
    after.used < before.used || before.resets_at.is_some_and(|at| at <= after.from)
}

/// Percentage points used in each hour of the day, in millionths. `hour_of` gives the local hour.
#[must_use]
pub fn use_by_hour(samples: &[Sample], hour_of: impl Fn(UtcDateTime) -> u8) -> [i64; 24] {
    let mut hours = [0; 24];
    for pair in samples.windows(2) {
        let (before, after) = (&pair[0], &pair[1]);
        if started_again(before, after) || after.from - before.to > HOUR_GAP {
            continue;
        }
        if let Some(hour) = hours.get_mut(usize::from(hour_of(after.from))) {
            *hour += after.used.micros() - before.used.micros();
        }
    }
    hours
}

/// Highest use and times used up in each day. `day_of` gives the local day.
///
/// A value that did not change counts for every day between its first and its last observation: use only
/// grows until the limit starts again, so it had to be the same in between.
#[must_use]
pub fn use_by_day(
    samples: &[Sample],
    day_of: impl Fn(UtcDateTime) -> Date,
) -> BTreeMap<Date, (Amount, u32)> {
    let mut days = BTreeMap::<Date, (Amount, u32)>::new();
    let mut was_exhausted = false;
    for sample in samples {
        let (first, last) = (day_of(sample.from), day_of(sample.to));
        let mut day = Some(first);
        while let Some(current) = day.filter(|day| *day <= last) {
            let entry = days.entry(current).or_insert((sample.used, 0));
            entry.0 = entry.0.max(sample.used);
            day = current.next_day();
        }
        let exhausted = sample.used >= Amount::HUNDRED;
        if exhausted
            && !was_exhausted
            && let Some(entry) = days.get_mut(&first)
        {
            entry.1 += 1;
        }
        was_exhausted = exhausted;
    }
    days
}

/// Reads a date such as `2025-02-01`.
#[must_use]
pub fn parse_day(text: &str) -> Option<Date> {
    let mut parts = text.split('-');
    let (year, month, day) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() || (year.len(), month.len(), day.len()) != (4, 2, 2) {
        return None;
    }
    let month = Month::try_from(month.parse::<u8>().ok()?).ok()?;
    Date::from_calendar_date(year.parse().ok()?, month, day.parse().ok()?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    fn at(minutes: i64) -> UtcDateTime {
        START + Duration::minutes(minutes)
    }

    fn sample(minute: i64, used: i64, reset: Option<i64>) -> Sample {
        Sample {
            from: at(minute),
            to: at(minute),
            used: Amount::from_micros(used * 1_000_000).unwrap(),
            resets_at: reset.map(at),
        }
    }

    fn project(samples: &[Sample], now: UtcDateTime) -> Projection {
        super::project(samples, WindowKind::Other, now)
    }

    /// Whole points left at the reset.
    fn lasts(projection: &Projection) -> Option<i64> {
        match projection {
            Projection::Lasts { left } => left.map(|left| left.micros() / 1_000_000),
            other => panic!("it lasts: {other:?}"),
        }
    }

    #[test]
    fn the_use_before_the_first_sample_counts() {
        // Seen for ten minutes, at the end of the fourth hour of five: 40 points in four hours.
        let samples = [sample(230, 40, Some(300)), sample(240, 40, Some(300))];
        assert_eq!(project(&samples, at(240)), Projection::Unknown);
        let five_hours = WindowKind::Rolling { minutes: 300 };
        let left = lasts(&super::project(&samples, five_hours, at(240))).unwrap();
        assert!((44..=50).contains(&left), "{left}");
        // The old period went on after the supposed start, so the start is not known.
        let mut early = vec![sample(100, 90, Some(300))];
        early.extend(samples);
        assert_eq!(
            super::project(&early, five_hours, at(240)),
            Projection::Unknown
        );
    }

    #[test]
    fn a_busy_afternoon_is_not_the_rate_of_a_week() {
        // Two points a day during three days, and four in the last three hours.
        let day = 24 * 60;
        let samples = [
            sample(day, 2, Some(7 * day)),
            sample(2 * day, 4, Some(7 * day)),
            sample(3 * day - 180, 6, Some(7 * day)),
            sample(3 * day, 10, Some(7 * day)),
        ];
        let left = lasts(&super::project(&samples, WindowKind::Weekly, at(3 * day))).unwrap();
        assert!((60..=68).contains(&left), "{left}");
    }

    #[test]
    fn a_month_has_its_own_length() {
        let start = |text: &str| {
            let end = UtcDateTime::new(parse_day(text).unwrap(), time::Time::MIDNIGHT);
            period_start(WindowKind::Monthly, end).unwrap().date()
        };
        assert_eq!(start("2027-01-01"), parse_day("2026-12-01").unwrap());
        assert_eq!(start("2024-03-01"), parse_day("2024-02-01").unwrap());
    }

    fn steady(reset: Option<i64>) -> Vec<Sample> {
        // Ten points each half hour.
        (0..=4).map(|i| sample(i * 30, i * 10, reset)).collect()
    }

    #[test]
    fn a_steady_rate_gives_a_narrow_range() {
        // 60 points are left, at 20 points an hour: 3 hours after minute 120.
        let Projection::RunsOut { from, to: Some(to) } = project(&steady(Some(600)), at(120))
        else {
            panic!("it runs out");
        };
        assert!(from < at(300) && from > at(270), "{from}");
        assert!(to > at(300) && to < at(330), "{to}");
    }

    #[test]
    fn a_reset_in_between_changes_the_answer() {
        let left = lasts(&project(&steady(Some(250)), at(120))).unwrap();
        assert!((14..=17).contains(&left), "{left}");
        // Only the fast rate arrives before the reset.
        let result = project(&steady(Some(300)), at(120));
        assert!(matches!(result, Projection::RunsOut { to: None, .. }));
        // Without a known reset there is still a rate.
        let result = project(&steady(None), at(120));
        assert!(matches!(result, Projection::RunsOut { to: Some(_), .. }));
    }

    #[test]
    fn a_change_of_rate_widens_the_range() {
        let mut samples = steady(Some(6000));
        samples.push(sample(240, 41, Some(6000)));
        let result = project(&samples, at(240));
        assert!(
            matches!(result, Projection::RunsOut { to: None, .. }),
            "{result:?}"
        );
    }

    #[test]
    fn little_or_old_data_gives_no_answer() {
        let unknown = |samples: &[Sample], now| {
            assert_eq!(project(samples, at(now)), Projection::Unknown);
        };
        unknown(&[], 0);
        unknown(&[sample(0, 10, Some(300)), sample(29, 20, Some(300))], 29);
        unknown(&steady(Some(600)), 120 + 181);
        // The period already ended.
        unknown(&steady(Some(125)), 125);
        // Two hours say nothing about a month.
        unknown(
            &[sample(0, 10, Some(40_000)), sample(120, 11, Some(40_000))],
            120,
        );
        // Nothing is left to use up.
        unknown(&[sample(0, 90, Some(300)), sample(60, 100, Some(300))], 60);
        // No use and no reset.
        unknown(&[sample(0, 10, None), sample(60, 10, None)], 60);
    }

    #[test]
    fn only_the_current_period_counts() {
        let mut samples = vec![sample(-120, 0, Some(-10)), sample(-60, 90, Some(-10))];
        samples.extend(steady(Some(600)));
        assert_eq!(
            project(&samples, at(120)),
            project(&steady(Some(600)), at(120))
        );
        // Also when the new period already has more use than the old one had.
        let samples = [
            sample(-60, 5, Some(-10)),
            sample(0, 40, Some(600)),
            sample(60, 40, Some(600)),
        ];
        assert_eq!(lasts(&project(&samples, at(60))), Some(60));
    }

    #[test]
    fn use_goes_to_the_hour_in_which_it_was_seen() {
        let samples = [
            sample(0, 10, None),
            sample(50, 15, None),
            sample(70, 18, None),
            // Nobody knows when this was used.
            sample(300, 60, None),
            // Started again.
            sample(310, 2, None),
            sample(320, 3, None),
        ];
        let hours = use_by_hour(&samples, UtcDateTime::hour);
        assert_eq!(
            (hours[0], hours[1], hours[5]),
            (5_000_000, 3_000_000, 1_000_000)
        );
        assert_eq!(hours.iter().sum::<i64>(), 9_000_000);
    }

    #[test]
    fn use_goes_to_the_local_day() {
        // One day and two hours after the epoch in UTC is still the first day further west.
        let west = |at: UtcDateTime| (at - Duration::hours(6)).date();
        let hour = 60;
        let samples = [
            sample(20 * hour, 40, None),
            sample(26 * hour, 100, None),
            sample(27 * hour, 100, None),
            sample(40 * hour, 5, None),
            // Seen on the third day and again, without a change, on the fifth.
            Sample {
                to: at(110 * hour),
                ..sample(60 * hour, 30, None)
            },
        ];
        let days: Vec<_> = use_by_day(&samples, west)
            .into_iter()
            .map(|(day, (used, times))| (day.day(), used.micros() / 1_000_000, times))
            .collect();
        assert_eq!(
            days,
            [(1, 100, 1), (2, 5, 0), (3, 30, 0), (4, 30, 0), (5, 30, 0)]
        );
        let utc = use_by_day(&samples[..3], UtcDateTime::date);
        assert_eq!(utc.len(), 2);
    }

    #[test]
    fn days_are_strict() {
        assert_eq!(parse_day("2024-02-29").unwrap().to_string(), "2024-02-29");
        for text in [
            "2025-02-29",
            "2025-2-01",
            "2025-02-01x",
            "2025-02-01-1",
            "",
            "+025-02-01x",
        ] {
            assert_eq!(parse_day(text), None, "{text}");
        }
    }
}
