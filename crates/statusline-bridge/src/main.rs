//! Status line command for Claude Code. It keeps the usage percentages that Claude Code gives to every status
//! line, and nothing else. Contract: <https://code.claude.com/docs/en/statusline>, read on 2026-12-22.
//!
//! It lives in the `bridge` directory of the app and works only while `binding.json` is there. It never fails:
//! an error here would be visible in the terminal of the user.

use std::{
    env, fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};

/// Larger inputs are not read as usage.
const MAX_JSON: usize = 256 * 1024;
/// Larger inputs are not passed on either.
const MAX_INPUT: u64 = 8 * 1024 * 1024;
/// How long a higher value wins over a lower one of the same period. A session that is idle repeats old values
/// next to a session in use. After this time the lower one is believed: the provider may have given quota back.
const TRUST: i64 = 600;

/// What the app wrote when it connected the account.
#[derive(Deserialize)]
struct Binding {
    /// The status line that the user had before.
    command: Option<String>,
}

#[derive(Deserialize)]
struct Input {
    rate_limits: Option<Limits>,
}

#[derive(Deserialize)]
struct Limits {
    five_hour: Option<Limit>,
    seven_day: Option<Limit>,
}

#[derive(Deserialize)]
struct Limit {
    used_percentage: f64,
    resets_at: Option<i64>,
}

/// The file that the app reads.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Usage {
    v: u8,
    five_hour: Option<Window>,
    seven_day: Option<Window>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Window {
    used_percentage: f64,
    resets_at: Option<i64>,
    observed_at: i64,
}

fn main() {
    let _ = run();
}

fn run() -> Option<()> {
    let dir = env::current_exe().ok()?.parent()?.to_owned();
    let binding: Binding = read(&dir.join("binding.json"))?;
    let mut input = Vec::new();
    io::stdin().take(MAX_INPUT).read_to_end(&mut input).ok()?;
    // First, because Claude Code ends this program when a newer update arrives.
    let _ = record(&dir, &input);
    pass_on(&binding.command?, &input)
}

fn read<T: for<'a> Deserialize<'a>>(path: &Path) -> Option<T> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

fn record(dir: &Path, input: &[u8]) -> Option<()> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
    let file = dir.join("usage.json");
    let usage = update(read(&file), input, i64::try_from(now.as_secs()).ok()?)?;
    // Several sessions may write at once, so each one has its own temporary file.
    let temporary = dir.join(format!("usage.{}.tmp", std::process::id()));
    fs::write(&temporary, serde_json::to_vec(&usage).ok()?).ok()?;
    if fs::rename(&temporary, file).is_err() {
        let _ = fs::remove_file(temporary);
    }
    Some(())
}

/// `None` when the input says nothing about usage.
fn update(before: Option<Usage>, input: &[u8], now: i64) -> Option<Usage> {
    if input.len() > MAX_JSON {
        return None;
    }
    let limits = serde_json::from_slice::<Input>(input).ok()?.rate_limits?;
    let before = before.filter(|usage| usage.v == 1).unwrap_or_default();
    let after = Usage {
        v: 1,
        five_hour: merge(before.five_hour, limits.five_hour, now),
        seven_day: merge(before.seven_day, limits.seven_day, now),
    };
    (after.five_hour.is_some() || after.seven_day.is_some()).then_some(after)
}

fn merge(before: Option<Window>, new: Option<Limit>, now: i64) -> Option<Window> {
    let Some(new) = new.filter(|n| (0.0..=100.0).contains(&n.used_percentage)) else {
        return before;
    };
    let recent = before.filter(|b| (0..TRUST).contains(&(now - b.observed_at)));
    if let Some(recent) = recent {
        let older = new.resets_at < recent.resets_at;
        let less =
            new.resets_at == recent.resets_at && new.used_percentage < recent.used_percentage;
        if older || less {
            return Some(recent);
        }
    }
    Some(Window {
        used_percentage: new.used_percentage,
        resets_at: new.resets_at,
        observed_at: now,
    })
}

/// Runs the previous status line of the user as Claude Code would, and shows what it prints.
fn pass_on(command: &str, input: &[u8]) -> Option<()> {
    let mut shell = if let Some(bash) = git_bash() {
        let mut shell = Command::new(bash);
        shell.arg("-c");
        shell
    } else {
        let mut shell = Command::new("powershell.exe");
        shell.args(["-NoProfile", "-Command"]);
        shell
    };
    let mut child = shell.arg(command).stdin(Stdio::piped()).spawn().ok()?;
    // It may not read its input at all.
    let _ = child.stdin.take()?.write_all(input);
    child.wait().ok().map(drop)
}

/// The Bash that started this program, if it was one. The `bash.exe` of Windows is another system (WSL).
fn git_bash() -> Option<PathBuf> {
    env::var_os("MSYSTEM")?;
    let windows = PathBuf::from(env::var_os("SystemRoot")?);
    env::split_paths(&env::var_os("PATH")?)
        .filter(|folder| folder.is_absolute() && !folder.starts_with(&windows))
        .map(|folder| folder.join("bash.exe"))
        .find(|file| file.is_file() && !file.to_string_lossy().contains("WindowsApps"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const INPUT: &str = r#"{"session_id":"secret-session","cwd":"C:/private","cost":{"total_cost_usd":1},
        "rate_limits":{"five_hour":{"used_percentage":23.5,"resets_at":1738425600},
        "seven_day":{"used_percentage":41.2,"resets_at":1738857600},"spend_limit":{"used_percentage":1}}}"#;

    fn five(used: f64, resets_at: i64) -> Vec<u8> {
        format!(r#"{{"rate_limits":{{"five_hour":{{"used_percentage":{used},"resets_at":{resets_at}}}}}}}"#)
            .into_bytes()
    }

    fn after(before: Option<Usage>, input: &[u8], now: i64) -> (f64, i64) {
        let window = update(before, input, now).unwrap().five_hour.unwrap();
        (window.used_percentage, window.observed_at)
    }

    #[test]
    fn only_the_usage_is_kept() {
        let usage = update(None, INPUT.as_bytes(), 1_738_410_000).unwrap();
        let text = serde_json::to_string_pretty(&usage).unwrap();
        // The adapter reads the same file in its tests.
        let expected = include_str!("../../providers/fixtures/claude/usage.json");
        assert_eq!(text.trim(), expected.replace('\r', "").trim());
    }

    #[test]
    fn an_idle_session_does_not_bring_old_values_back() {
        let first = update(None, &five(50.0, 9000), 1000);
        assert_eq!(after(first.clone(), &five(40.0, 9000), 1100), (50.0, 1000));
        assert_eq!(after(first.clone(), &five(99.0, 8000), 1100), (50.0, 1000));
        assert_eq!(after(first.clone(), &five(50.0, 9000), 1100), (50.0, 1100));
        assert_eq!(after(first.clone(), &five(1.0, 27000), 1100), (1.0, 1100));
        // Later, or after the clock was moved back, the newest one is believed.
        assert_eq!(after(first.clone(), &five(40.0, 9000), 1600), (40.0, 1600));
        assert_eq!(after(first, &five(40.0, 9000), 500), (40.0, 500));
    }

    #[test]
    fn a_window_that_is_missing_keeps_its_last_value() {
        let first = update(None, INPUT.as_bytes(), 1000).unwrap();
        let second = update(Some(first.clone()), &five(30.0, 1_738_425_600), 2000).unwrap();
        assert_eq!(second.seven_day, first.seven_day);
        assert_eq!(second.five_hour.unwrap().observed_at, 2000);
    }

    #[test]
    fn anything_else_is_ignored() {
        let long = vec![b' '; MAX_JSON + 1];
        for input in [
            &b""[..],
            b"[]",
            b"{}",
            br#"{"rate_limits":null}"#,
            br#"{"rate_limits":{}}"#,
            br#"{"rate_limits":{"five_hour":{"used_percentage":101}}}"#,
            br#"{"rate_limits":{"five_hour":{"used_percentage":-1}}}"#,
            br#"{"rate_limits":{"five_hour":{"used_percentage":"9"}}}"#,
            &long,
        ] {
            assert_eq!(update(None, input, 1000), None);
        }
    }
}
