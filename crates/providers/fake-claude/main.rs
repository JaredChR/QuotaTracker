//! Stand-in for `claude`. The name of its folder chooses how it behaves.
#![allow(clippy::print_stdout, clippy::unwrap_used)]

use std::{
    env,
    io::{self, Write},
    process::exit,
};

const ANSWER: &str = include_str!("../fixtures/claude/usage-2.1.354.jsonl");

fn main() {
    let program = env::current_exe().unwrap();
    let scenario = program.parent().unwrap().file_name().unwrap().to_owned();
    let scenario = scenario.to_str().unwrap();
    let args: Vec<_> = env::args().skip(1).collect();
    let args: Vec<_> = args.iter().map(String::as_str).collect();
    match args[..] {
        ["--version"] if scenario == "old" => println!("2.0.63 (Claude Code)"),
        ["--version"] => println!("2.1.354 (Claude Code)"),
        ["auth", "status", "--json"] => {
            let signed_in = scenario != "signed-out";
            println!("{{\n  \"loggedIn\": {signed_in}\n}}");
            exit(i32::from(!signed_in));
        }
        // Without these the hooks of the user would run every time, and a session would be saved.
        ["-p", "/usage", ref rest @ ..]
            if rest.contains(&"--no-session-persistence")
                && rest.iter().any(|a| a.contains(r#""disableAllHooks":true"#)) =>
        {
            match scenario {
                "fails" => exit(1),
                "broken" => println!("not json"),
                // What 2.1.354 answers without a claude.ai session.
                "signed-out" | "key" => print!("{}", ANSWER.replace("usage_report", "other")),
                "env" => {
                    let safe = rest.contains(&"--safe-mode")
                        && rest.contains(&"--strict-mcp-config")
                        && rest
                            .windows(2)
                            .any(|w| w[0] == "--tools" && w[1].is_empty())
                        && rest
                            .iter()
                            .any(|a| a.contains(r#""remoteControlAtStartup":false"#));
                    let guarded = env::var("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC")
                        .ok()
                        .as_deref()
                        == Some("1");
                    if !safe || !guarded {
                        exit(64);
                    }
                    print!("{ANSWER}");
                }
                "success-nonzero" => {
                    print!("{ANSWER}");
                    io::stdout().flush().unwrap();
                    exit(1);
                }
                "no-result" => {
                    let report: Vec<_> = ANSWER
                        .lines()
                        .filter(|line| !line.contains("\"type\":\"result\""))
                        .collect();
                    println!("{}", report.join("\n"));
                }
                "is-error" => {
                    print!(
                        "{}",
                        ANSWER.replace("\"is_error\":false", "\"is_error\":true")
                    );
                }
                "error-subtype" => {
                    print!(
                        "{}",
                        ANSWER.replace(
                            "\"subtype\":\"success\"",
                            "\"subtype\":\"error_during_execution\""
                        )
                    );
                }
                "truncated" => {
                    let line = ANSWER.lines().nth(1).unwrap();
                    print!("{}", &line[..line.len() / 2]);
                    io::stdout().flush().unwrap();
                }
                _ => print!("{ANSWER}"),
            }
        }
        // Anything else could be a prompt, which spends quota.
        _ => panic!("never used"),
    }
}
