//! The program as Claude Code starts it.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Output, Stdio},
};

use tempfile::TempDir;

const INPUT: &[u8] =
    br#"{"cwd":"C:/private","rate_limits":{"five_hour":{"used_percentage":10,"resets_at":99}}}"#;

fn install(binding: Option<&str>) -> TempDir {
    let dir = tempfile::Builder::new().prefix("a b'c").tempdir().unwrap();
    fs::copy(
        env!("CARGO_BIN_EXE_statusline-bridge"),
        dir.path().join("bridge.exe"),
    )
    .unwrap();
    if let Some(binding) = binding {
        fs::write(dir.path().join("binding.json"), binding).unwrap();
    }
    dir
}

fn feed(command: &mut Command) -> Output {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let _ = child.stdin.take().unwrap().write_all(INPUT);
    child.wait_with_output().unwrap()
}

fn quiet(output: &Output) -> bool {
    output.status.success() && output.stdout.is_empty() && output.stderr.is_empty()
}

fn usage(dir: &Path) -> Option<String> {
    fs::read_to_string(dir.join("usage.json")).ok()
}

#[test]
fn it_records_only_while_the_account_is_connected() {
    let connected = install(Some(r#"{"command":null}"#));
    assert!(quiet(&feed(&mut Command::new(
        connected.path().join("bridge.exe")
    ))));
    let text = usage(connected.path()).unwrap();
    assert!(text.contains("\"used_percentage\":10.0") && !text.contains("private"));
    assert_eq!(fs::read_dir(connected.path()).unwrap().count(), 3);

    for binding in [None, Some("broken")] {
        let gone = install(binding);
        assert!(quiet(&feed(&mut Command::new(
            gone.path().join("bridge.exe")
        ))));
        assert_eq!(usage(gone.path()), None);
    }
}

#[test]
fn the_previous_status_line_receives_the_same_input() {
    let previous = "$i = [Console]::In.ReadToEnd(); Write-Output (\"mine \" + $i.Length)";
    let binding = serde_json::json!({ "command": previous }).to_string();
    let dir = install(Some(&binding));
    let output = feed(Command::new(dir.path().join("bridge.exe")).env_remove("MSYSTEM"));
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    assert_eq!(text.trim(), format!("mine {}", INPUT.len()));
    assert!(usage(dir.path()).is_some());
}

#[test]
fn a_path_with_spaces_works_through_powershell() {
    let dir = install(Some(r#"{"command":null}"#));
    // The form that the app writes for such a path.
    let path = dir
        .path()
        .join("bridge.exe")
        .to_string_lossy()
        .replace('\\', "/");
    let script = format!("& '{}'", path.replace('\'', "\'\'"));
    let output = feed(Command::new("powershell").args(["-NoProfile", "-Command", &script]));
    assert!(quiet(&output), "{output:?}");
    assert!(usage(dir.path()).is_some());
}
