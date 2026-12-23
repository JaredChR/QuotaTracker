//! Stand-in for `claude`. The name of its folder chooses how it behaves.
#![allow(clippy::print_stdout, clippy::unwrap_used)]

use std::{env, process::exit};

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
                _ => print!("{ANSWER}"),
            }
        }
        // Anything else could be a prompt, which spends quota.
        _ => panic!("never used"),
    }
}
