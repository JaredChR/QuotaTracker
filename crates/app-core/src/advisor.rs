//! Says which account to use now, with fixed rules and local data. It never switches anything.

use std::cmp::Ordering;

use core_domain::{AccountId, Availability, ProviderId, Summary};
use time::UtcDateTime;

/// What the user told about an account.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AccountRule {
    /// Percentage that the user keeps for later.
    pub reserve: u8,
    /// 1 is used first and 3 last.
    pub priority: u8,
}

impl AccountRule {
    /// Whether both values are in their range.
    #[must_use]
    pub const fn is_valid(self) -> bool {
        self.reserve <= 100 && matches!(self.priority, 1..=3)
    }
}

impl Default for AccountRule {
    fn default() -> Self {
        Self {
            reserve: 0,
            priority: 2,
        }
    }
}

/// An account with the facts that the rules use.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    /// The account.
    pub account_id: AccountId,
    /// Its provider.
    pub provider: ProviderId,
    /// What is left.
    pub summary: Summary,
    /// The user paused it.
    pub paused: bool,
    /// At the current rate it can be used up before it starts again.
    pub runs_out: bool,
    /// What the user told about it.
    pub rule: AccountRule,
}

/// Why an account is not recommended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Skipped {
    /// The user paused it.
    Paused,
    /// Nobody knows what is left.
    Unknown,
    /// Nothing is left.
    Exhausted,
    /// Only the part that the user keeps is left.
    Reserved,
}

/// The rule that put an account before another one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    /// The user prefers its provider for this task.
    Preferred,
    /// The user gave it more priority.
    Priority,
    /// The value of the other one is old.
    Recent,
    /// The other one can be used up soon.
    Lasts,
    /// It has more left than the other account of the same provider.
    MoreLeft,
    /// It starts again sooner, so less is lost by using it.
    SoonerReset,
}

/// The recommendation.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Advice {
    /// The best account of each provider, best first.
    pub best: Vec<AccountId>,
    /// Why the first one is before the others.
    pub reasons: Vec<Reason>,
    /// Accounts that cannot be recommended.
    pub skipped: Vec<(AccountId, Skipped)>,
}

type Rule = (Reason, fn(&Candidate, &Candidate) -> Ordering);

/// Rules that are fair between any two accounts.
const COMMON: [Rule; 3] = [
    (Reason::Priority, |a, b| {
        a.rule.priority.cmp(&b.rule.priority)
    }),
    (Reason::Recent, |a, b| a.summary.stale.cmp(&b.summary.stale)),
    (Reason::Lasts, |a, b| a.runs_out.cmp(&b.runs_out)),
];
/// Percentages of different providers are not the same amount, so this one is only for one provider.
const LEFT: Rule = (Reason::MoreLeft, |a, b| left(b).cmp(&left(a)));
const RESET: Rule = (Reason::SoonerReset, |a, b| reset(a).cmp(&reset(b)));

fn left(c: &Candidate) -> i64 {
    match c.summary.availability {
        Availability::Available { percent_left } => percent_left.micros(),
        _ => 0,
    }
}

fn reset(c: &Candidate) -> UtcDateTime {
    c.summary.resets_at.unwrap_or(UtcDateTime::MAX)
}

fn compare(rules: &[Rule], a: &Candidate, b: &Candidate) -> (Ordering, Option<Reason>) {
    rules
        .iter()
        .map(|(reason, rule)| (rule(a, b), Some(*reason)))
        .find(|(order, _)| order.is_ne())
        .unwrap_or((Ordering::Equal, None))
}

fn skipped(c: &Candidate) -> Option<Skipped> {
    if c.paused {
        return Some(Skipped::Paused);
    }
    match c.summary.availability {
        Availability::Unknown(_) => Some(Skipped::Unknown),
        Availability::Exhausted => Some(Skipped::Exhausted),
        Availability::Available { percent_left }
            if percent_left.micros() <= i64::from(c.rule.reserve) * 1_000_000 =>
        {
            Some(Skipped::Reserved)
        }
        Availability::Available { .. } => None,
    }
}

/// Orders the accounts. First the best one of each provider, then those between them.
#[must_use]
pub fn advise(candidates: &[Candidate], preferred: Option<&ProviderId>) -> Advice {
    let mut advice = Advice::default();
    let mut usable = Vec::new();
    for candidate in candidates {
        match skipped(candidate) {
            Some(why) => advice.skipped.push((candidate.account_id, why)),
            None => usable.push(candidate),
        }
    }
    let [priority, recent, lasts] = COMMON;
    let inside = [priority, recent, lasts, LEFT, RESET];
    let between = [priority, recent, lasts, RESET];
    // The sort is stable, so equal accounts keep the order of the list.
    usable.sort_by(|a, b| {
        a.provider
            .cmp(&b.provider)
            .then_with(|| compare(&inside, a, b).0)
    });
    let mut best: Vec<&Candidate> = Vec::new();
    let mut second: Vec<&Candidate> = Vec::new();
    for candidate in usable {
        let known = |list: &[&Candidate]| list.iter().any(|c| c.provider == candidate.provider);
        if !known(&best) {
            best.push(candidate);
        } else if !known(&second) {
            second.push(candidate);
        }
    }
    let other = |c: &Candidate| preferred != Some(&c.provider);
    best.sort_by(|a, b| {
        other(a)
            .cmp(&other(b))
            .then_with(|| compare(&between, a, b).0)
    });
    if let Some(first) = best.first() {
        if let Some(next) = best.get(1) {
            advice.reasons.extend(if other(first) == other(next) {
                compare(&between, first, next).1
            } else {
                Some(Reason::Preferred)
            });
        }
        if let Some(same) = second.iter().find(|c| c.provider == first.provider) {
            let reason = compare(&inside, first, same).1;
            advice
                .reasons
                .extend(reason.filter(|r| !advice.reasons.contains(r)));
        }
    }
    advice.best = best.iter().map(|c| c.account_id).collect();
    advice
}

#[cfg(test)]
mod tests {
    use core_domain::{Amount, UnknownReason};
    use time::Duration;
    use uuid::Uuid;

    use super::*;

    fn account(number: u128, provider: &str, left: i64, hours: i64) -> Candidate {
        Candidate {
            account_id: AccountId::new(Uuid::from_u128(number)),
            provider: ProviderId::new(provider).unwrap(),
            summary: Summary {
                availability: Availability::Available {
                    percent_left: Amount::from_micros(left * 1_000_000).unwrap(),
                },
                window: None,
                resets_at: Some(UtcDateTime::UNIX_EPOCH + Duration::hours(hours)),
                incomplete: false,
                stale: false,
            },
            paused: false,
            runs_out: false,
            rule: AccountRule::default(),
        }
    }

    fn numbers(advice: &Advice) -> Vec<u128> {
        let number = |id: &AccountId| Uuid::parse_str(&id.to_string()).unwrap().as_u128();
        advice.best.iter().map(number).collect()
    }

    #[test]
    fn inside_a_provider_more_left_wins() {
        let all = [account(1, "a", 20, 1), account(2, "a", 68, 5)];
        let advice = advise(&all, None);
        assert_eq!(numbers(&advice), [2]);
        assert_eq!(advice.reasons, [Reason::MoreLeft]);
    }

    #[test]
    fn percentages_of_different_providers_are_not_compared() {
        let all = [account(1, "a", 99, 9), account(2, "b", 5, 1)];
        let advice = advise(&all, None);
        assert_eq!(numbers(&advice), [2, 1]);
        assert_eq!(advice.reasons, [Reason::SoonerReset]);
    }

    #[test]
    fn each_rule_goes_before_the_next_one() {
        let mut all = [account(1, "a", 90, 1), account(2, "b", 10, 9)];
        let check = |all: &[Candidate], preferred: Option<&ProviderId>, first, reason| {
            let advice = advise(all, preferred);
            assert_eq!((numbers(&advice)[0], advice.reasons), (first, vec![reason]));
        };
        check(&all, None, 1, Reason::SoonerReset);
        all[0].runs_out = true;
        check(&all, None, 2, Reason::Lasts);
        all[1].summary.stale = true;
        check(&all, None, 1, Reason::Recent);
        all[1].rule.priority = 1;
        check(&all, None, 2, Reason::Priority);
        let preferred = all[0].provider.clone();
        check(&all, Some(&preferred), 1, Reason::Preferred);
    }

    #[test]
    fn what_cannot_be_used_is_explained() {
        use Skipped::{Exhausted, Paused, Reserved, Unknown};
        let mut all = [1, 2, 3, 4, 5].map(|n| account(n, "a", 30, 1));
        all[0].paused = true;
        all[1].summary.availability = Availability::Exhausted;
        all[2].summary.availability = Availability::Unknown(UnknownReason::NeverSynced);
        all[3].rule.reserve = 30;
        all[4].rule.reserve = 29;
        let advice = advise(&all, None);
        assert_eq!(numbers(&advice), [5]);
        assert_eq!(advice.reasons, []);
        let why: Vec<_> = advice.skipped.iter().map(|(_, why)| *why).collect();
        assert_eq!(why, [Paused, Exhausted, Unknown, Reserved]);
        assert_eq!(advise(&[], None), Advice::default());
    }
}
