//! Every way in which a CLI can misbehave ends before the deadline and leaves no process behind.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use std::{
    ffi::OsString,
    path::Path,
    process::Command as Tool,
    time::{Duration, Instant},
};

use cli_runner::{Command, Limits, Output, Program, RunError, Runner, strip_ansi};
use tempfile::TempDir;

const SHORT: Duration = Duration::from_millis(1500);

struct Fixture {
    dir: TempDir,
    program: Program,
    runner: Runner,
}

fn fixture(deadline: Duration) -> Fixture {
    let path = Path::new(env!("CARGO_BIN_EXE_fake-cli"));
    let program = Program::verify(path, &[path.parent().unwrap().to_owned()]).unwrap();
    let dir = TempDir::new().unwrap();
    let runner = Runner::new(
        dir.path().to_owned(),
        Limits {
            deadline,
            max_output: 100_000,
        },
    );
    Fixture {
        dir,
        program,
        runner,
    }
}

impl Fixture {
    fn command(&self, args: &'static [&'static str]) -> Command<'_> {
        Command {
            program: &self.program,
            args,
            env: &[],
        }
    }

    async fn run(&self, args: &'static [&'static str]) -> Result<Output, RunError> {
        self.runner.run(self.command(args)).await
    }
}

fn is_running(process_id: &str) -> bool {
    let filter = format!("PID eq {process_id}");
    let list = Tool::new("tasklist")
        .args(["/NH", "/FI", &filter])
        .output()
        .unwrap();
    String::from_utf8_lossy(&list.stdout).contains("fake-cli")
}

/// Windows ends the processes of a job at once but takes a moment to remove them.
fn assert_gone(process_id: &str) {
    let start = Instant::now();
    while is_running(process_id) {
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "process {process_id} is still running"
        );
    }
}

#[tokio::test]
async fn normal_programs_return_their_output() {
    let f = fixture(Duration::from_secs(20));
    for (args, code, text) in [
        (&["normal"] as &[&str], 0, "{\"percent\":40}\r\n"),
        (&["slow"], 0, "{\"percent\":40}\r\n"),
        (&["crash"], 3, "{\"perc"),
        (&["partial"], 0, "{\"percent\":"),
        (&["signed-out"], 1, ""),
        (&["unknown"], 64, ""),
    ] {
        let output = f.run(args).await.unwrap();
        let stdout = String::from_utf8(output.stdout).unwrap();
        assert_eq!(
            (output.code, stdout.replace('\r', "")),
            (Some(code), text.replace('\r', "")),
            "{args:?}"
        );
    }
    let noisy = f.run(&["ansi"]).await.unwrap().stdout;
    assert_eq!(
        strip_ansi(str::from_utf8(&noisy).unwrap()).trim(),
        "{\"percent\":40}"
    );
}

#[tokio::test]
async fn a_hanging_program_is_ended_at_the_deadline() {
    let f = fixture(SHORT);
    let start = Instant::now();
    assert!(matches!(f.run(&["hang"]).await, Err(RunError::Timeout)));
    assert!(start.elapsed() < SHORT + Duration::from_secs(2));
    // The turn was given back.
    assert!(f.run(&["normal"]).await.is_ok());
}

#[tokio::test]
async fn endless_output_is_cut() {
    let f = fixture(Duration::from_secs(20));
    let start = Instant::now();
    assert!(matches!(
        f.run(&["flood"]).await,
        Err(RunError::TooMuchOutput)
    ));
    assert!(start.elapsed() < Duration::from_secs(10));

    let mut session = f.runner.open(f.command(&["flood"])).await.unwrap();
    assert!(matches!(
        session.read_line().await,
        Err(RunError::TooMuchOutput)
    ));
}

#[tokio::test]
async fn a_child_left_behind_does_not_block_and_does_not_survive() {
    let f = fixture(Duration::from_secs(20));
    let start = Instant::now();
    let output = f.run(&["leave-child"]).await.unwrap();
    assert!(start.elapsed() < Duration::from_secs(10));
    assert_gone(String::from_utf8(output.stdout).unwrap().trim());
}

#[tokio::test]
async fn dropping_a_session_ends_the_whole_tree() {
    let f = fixture(Duration::from_secs(20));
    let mut session = f
        .runner
        .open(f.command(&["hang-with-child"]))
        .await
        .unwrap();
    let child = String::from_utf8(session.read_line().await.unwrap()).unwrap();
    let parent = session.process_id().unwrap().to_string();
    assert!(is_running(&parent) && is_running(&child));
    drop(session);
    assert_gone(&parent);
    assert_gone(&child);
}

#[tokio::test]
async fn a_conversation_has_one_deadline_and_ends_politely() {
    let f = fixture(Duration::from_secs(20));
    let mut session = f.runner.open(f.command(&["echo"])).await.unwrap();
    for text in ["one", "ñ"] {
        session.send_line(text).await.unwrap();
        assert_eq!(
            session.read_line().await.unwrap(),
            format!("echo {text}").as_bytes()
        );
    }
    let process = session.process_id().unwrap().to_string();
    let start = Instant::now();
    session.finish().await;
    assert!(
        start.elapsed() < Duration::from_millis(1900),
        "it did not end by itself"
    );
    assert_gone(&process);

    let f = fixture(SHORT);
    let mut silent = f.runner.open(f.command(&["echo"])).await.unwrap();
    assert!(matches!(silent.read_line().await, Err(RunError::Timeout)));
    let mut ended = fixture(Duration::from_secs(20));
    ended.runner = f.runner.clone();
    drop(silent);
    let mut partial = ended
        .runner
        .open(ended.command(&["partial"]))
        .await
        .unwrap();
    assert!(matches!(partial.read_line().await, Err(RunError::Closed)));
}

#[tokio::test]
async fn session_finish_lets_a_cli_write_its_final_message() {
    let f = fixture(Duration::from_secs(20));
    let runner = Runner::new(f.dir.path().to_owned(), Limits::default());
    let mut session = runner.open(f.command(&["final-burst"])).await.unwrap();
    assert_eq!(session.read_line().await.unwrap(), b"ready");
    session.finish().await;
    assert!(f.dir.path().join("finished.marker").is_file());
}

#[tokio::test]
async fn only_allowed_variables_reach_the_program() {
    let f = fixture(Duration::from_secs(20));
    let profile = [("CODEX_HOME", OsString::from("C:\\profile"))];
    let command = Command {
        env: &profile,
        ..f.command(&["environment"])
    };
    let stdout = String::from_utf8(f.runner.run(command).await.unwrap().stdout).unwrap();
    // Cargo sets many variables for tests, so any leak would show them.
    assert!(std::env::var_os("CARGO_MANIFEST_DIR").is_some());
    let value = |name: &str| {
        stdout.lines().find_map(|l| {
            l.split_once('=')
                .filter(|(n, _)| n.eq_ignore_ascii_case(name))
                .map(|(_, v)| v)
        })
    };
    assert_eq!(value("CARGO_MANIFEST_DIR"), None);
    assert_eq!(value("CODEX_HOME"), Some("C:\\profile"));
    assert!(value("SystemRoot").is_some());
    let root = value("SystemRoot").unwrap().to_ascii_lowercase();
    assert!(
        value("PATH")
            .unwrap()
            .split(';')
            .all(|folder| folder.to_ascii_lowercase().starts_with(&root))
    );
    let folder = f.dir.path().file_name().unwrap().to_str().unwrap();
    assert!(value("cwd").unwrap().ends_with(folder));
}

#[tokio::test]
async fn programs_run_one_at_a_time_and_waiting_does_not_spend_the_deadline() {
    let f = fixture(Duration::from_secs(3));
    let start = Instant::now();
    let slow = || f.run(&["slow"]);
    let results = tokio::join!(slow(), slow(), slow(), slow());
    assert!(results.0.is_ok() && results.1.is_ok() && results.2.is_ok() && results.3.is_ok());
    assert!(start.elapsed() >= Duration::from_millis(1200));
}

#[tokio::test]
async fn programs_that_share_nothing_run_at_once() {
    let mut f = fixture(Duration::from_secs(20));
    f.runner = f.runner.at_once(2);
    let talk = || f.runner.open(f.command(&["echo"]));
    // Both are open at the same time, which one turn would never allow.
    let (mut one, mut two) = tokio::try_join!(talk(), talk()).unwrap();
    for session in [&mut one, &mut two] {
        session.send_line("a").await.unwrap();
        assert_eq!(session.read_line().await.unwrap(), b"echo a");
    }
}

#[tokio::test]
async fn long_error_output_neither_blocks_nor_grows() {
    let f = fixture(Duration::from_secs(20));
    let output = f.run(&["error-flood"]).await.unwrap();
    assert_eq!(output.code, Some(1));
    assert_eq!(output.stdout.trim_ascii(), b"done");
    assert_eq!(output.stderr.len(), 64 * 1024);
}

#[tokio::test]
async fn exact_reads_respect_the_limit_and_the_end() {
    let f = fixture(Duration::from_secs(20));
    let mut session = f.runner.open(f.command(&["echo"])).await.unwrap();
    session.send(b"one\ntwo\n").await.unwrap();
    assert_eq!(session.read_exact(6).await.unwrap(), b"echo o");
    assert_eq!(session.read_line().await.unwrap(), b"ne");
    assert_eq!(session.read_exact(8).await.unwrap(), b"echo two");
    assert!(matches!(
        session.read_exact(1_000_000).await,
        Err(RunError::TooMuchOutput)
    ));
    let ended = f.runner.clone();
    drop(session);
    let mut session = ended.open(f.command(&["old-version"])).await.unwrap();
    assert!(matches!(
        session.read_exact(1000).await,
        Err(RunError::Closed)
    ));
}
