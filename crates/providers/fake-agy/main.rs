//! Stand-in for `agy`. The name of its folder chooses how it behaves.
#![allow(clippy::print_stdout, clippy::print_stderr, clippy::unwrap_used)]

use std::{env, process::exit, thread::sleep, time::Duration};

fn main() {
    let program = env::current_exe().unwrap();
    let scenario = program.parent().unwrap().file_name().unwrap().to_owned();
    let scenario = scenario.to_str().unwrap();
    let args: Vec<_> = env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["--version"] => match scenario {
            "hangs" => sleep(Duration::from_secs(600)),
            "old" => println!("1.5.7"),
            _ => println!("1.6.1"),
        },
        ["usage", "--json"] => match scenario {
            "offline" => {
                eprintln!("Error: Post \"https://example.com\": dial tcp 127.0.0.1:9: refused");
                exit(1);
            }
            "fails" => {
                eprintln!("Error: something else");
                exit(1);
            }
            "broken" => println!("not json"),
            _ => println!(
                "{}",
                include_str!("../fixtures/antigravity/usage-1.6.1.json")
            ),
        },
        // Anything else could be a prompt, which spends quota.
        _ => panic!("never used"),
    }
}
