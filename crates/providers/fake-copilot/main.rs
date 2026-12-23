//! Stand-in for the `copilot` CLI. The file `scenario` in its home chooses how it behaves, and `requests` keeps
//! the methods that it received.
#![allow(clippy::print_stdout, clippy::unwrap_used)]

use std::{
    env, fs,
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
    process::exit,
    thread::sleep,
    time::Duration,
};

use serde_json::{Value, json};

fn main() {
    let home = PathBuf::from(env::var_os("COPILOT_HOME").unwrap());
    let gh = PathBuf::from(env::var_os("GH_CONFIG_DIR").unwrap());
    assert_eq!(fs::read_dir(gh).unwrap().count(), 0);
    // It is not inside the home that a test prepares, because signing out deletes it.
    let scenario = fs::read_to_string(home.parent().unwrap().join("scenario")).unwrap_or_default();
    let args: Vec<_> = env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["login", "--device-code"] => login(&home, &scenario),
        ["--headless", "--no-auto-update", "--stdio"] if scenario == "old" => exit(1),
        ["--headless", "--no-auto-update", "--stdio"] => serve(&home, &scenario),
        _ => panic!("never used"),
    }
}

fn login(home: &Path, scenario: &str) {
    let page = match scenario {
        "bad-address" => "https://evil.example/login/device",
        _ => "https://github.com/login/device",
    };
    println!("To authenticate, visit {page} and enter code AB12-CD34");
    println!("Waiting for authorization...");
    match scenario {
        "waits" => sleep(Duration::from_secs(600)),
        "refused" => exit(1),
        "plain-text" => fs::write(home.join("config.json"), r#"{"t":"gho_made_up"}"#).unwrap(),
        _ => fs::write(home.join("config.json"), r#"{"lastLoggedInUser":"x"}"#).unwrap(),
    }
}

fn serve(home: &Path, scenario: &str) {
    let mut input = io::stdin().lock();
    loop {
        let mut header = String::new();
        if input.read_line(&mut header).unwrap() == 0 {
            return;
        }
        let length = header.trim().strip_prefix("Content-Length: ").unwrap();
        let mut body = vec![0; length.parse::<usize>().unwrap() + 2];
        input.read_exact(&mut body).unwrap();
        let request: Value = serde_json::from_slice(&body[2..]).unwrap();
        let method = request["method"].as_str().unwrap();
        let log = home.parent().unwrap().join("requests");
        let before = fs::read_to_string(&log).unwrap_or_default();
        fs::write(&log, format!("{before}{method}\n")).unwrap();
        // Real ones arrive at any moment.
        say(&json!({"jsonrpc": "2.0", "method": "status.changed", "params": {}}));
        let signed_in = home.join("config.json").exists();
        let mut answer = json!({"jsonrpc": "2.0", "id": request["id"]});
        match method {
            "auth.getStatus" if scenario == "gh" => {
                answer["result"] =
                    json!({"isAuthenticated": true, "authType": "gh-cli", "login": "x"});
            }
            "auth.getStatus" if signed_in => {
                answer["result"] =
                    json!({"isAuthenticated": true, "authType": "user", "login": "someone"});
            }
            "auth.getStatus" => answer["result"] = json!({"isAuthenticated": false}),
            "account.getQuota" if scenario == "fails" => {
                answer["error"] = json!({"code": -32603, "message": "it failed"});
            }
            "account.getQuota" if scenario == "closes" => exit(1),
            "account.getQuota" => {
                let body = include_str!("../fixtures/copilot/quota-1.0.103.json");
                answer["result"] = serde_json::from_str(body).unwrap();
            }
            _ => answer["error"] = json!({"code": -32601, "message": "Unhandled method"}),
        }
        say(&answer);
    }
}

fn say(message: &Value) {
    let body = message.to_string();
    print!("Content-Length: {}\r\n\r\n{body}", body.len());
    io::stdout().flush().unwrap();
}
