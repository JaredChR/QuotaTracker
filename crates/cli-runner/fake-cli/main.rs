//! Stand-in for the official CLIs. The first argument chooses how it behaves.
#![allow(clippy::print_stdout, clippy::unwrap_used)]

use std::{
    env,
    io::{self, BufRead, Write},
    process::{Command, Stdio, exit},
    thread::sleep,
    time::Duration,
};

const FOREVER: Duration = Duration::from_secs(600);

fn child(inherit_output: bool) -> u32 {
    let output = if inherit_output {
        Stdio::inherit()
    } else {
        Stdio::null()
    };
    let program = env::current_exe().unwrap();
    // Not waited for on purpose: the runner must end it.
    #[allow(clippy::zombie_processes)]
    let child = Command::new(program)
        .arg("hang")
        .stdout(output)
        .spawn()
        .unwrap();
    child.id()
}

fn main() {
    let mode = env::args().nth(1).unwrap_or_default();
    match mode.as_str() {
        "normal" => println!(r#"{{"percent":40}}"#),
        "slow" => {
            sleep(Duration::from_millis(300));
            println!(r#"{{"percent":40}}"#);
        }
        "hang" => sleep(FOREVER),
        "hang-with-child" => {
            println!("{}", child(true));
            sleep(FOREVER);
        }
        "leave-child" => println!("{}", child(true)),
        "crash" => {
            print!(r#"{{"perc"#);
            io::stdout().flush().unwrap();
            exit(3);
        }
        "partial" => print!(r#"{{"percent":"#),
        "extra" => println!(r#"{{"percent":40,"new":[1,2]}}"#),
        "wrong-types" => println!(r#"{{"percent":"a lot"}}"#),
        "flood" => {
            let block = [b'x'; 8192];
            let mut out = io::stdout();
            while out.write_all(&block).is_ok() {}
        }
        "error-flood" => {
            let block = [b'e'; 8192];
            for _ in 0..64 {
                io::stderr().write_all(&block).unwrap();
            }
            println!("done");
            exit(1);
        }
        "ansi" => println!("\u{1b}[32m{{\"percent\":40}}\u{1b}[0m"),
        "signed-out" => {
            eprint_nothing();
            exit(1);
        }
        "old-version" => println!("fake-cli 0.0.1"),
        "environment" => {
            let mut names: Vec<_> = env::vars()
                .map(|(name, value)| format!("{name}={value}"))
                .collect();
            names.sort();
            println!(
                "{}\ncwd={}",
                names.join("\n"),
                env::current_dir().unwrap().display()
            );
        }
        "echo" => {
            for line in io::stdin().lock().lines() {
                println!("echo {}", line.unwrap());
            }
        }
        _ => exit(64),
    }
}

/// Writes more to the error output than a pipe holds, which would block a careless reader.
#[allow(clippy::print_stderr)]
fn eprint_nothing() {
    eprintln!("{}", "not signed in ".repeat(20_000));
}
