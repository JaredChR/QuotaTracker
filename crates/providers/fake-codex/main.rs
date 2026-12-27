//! Stand-in for `codex app-server`. The file `scenario` in its home chooses how it behaves, and `requests`
//! keeps what it received.
#![allow(clippy::print_stdout, clippy::unwrap_used)]

use std::{
    env, fs,
    io::{self, BufRead, Write},
    path::PathBuf,
    process::exit,
};

use serde_json::{Value, json};

fn say(message: &Value) {
    println!("{message}");
    io::stdout().flush().unwrap();
}

fn main() {
    assert_eq!(env::args().nth(1).as_deref(), Some("app-server"));
    let home = PathBuf::from(env::var_os("CODEX_HOME").unwrap());
    let scenario = fs::read_to_string(home.join("scenario")).unwrap_or_default();
    let config = fs::read_to_string(home.join("config.toml")).unwrap();
    assert!(config.contains("\"keyring\""));
    if scenario == "old" {
        exit(2);
    }
    let session = home.join("session");
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let mut log = fs::read_to_string(home.join("requests")).unwrap_or_default();
        log.push_str(&line);
        log.push('\n');
        fs::write(home.join("requests"), log).unwrap();
        let request: Value = serde_json::from_str(&line).unwrap();
        let id = &request["id"];
        let error = |code: i32, message: &str| json!({"id": id, "error": {"code": code, "message": message}});
        // Real ones arrive at any moment.
        say(&json!({"method": "remoteControl/status/changed", "params": {"status": "x"}}));
        match request["method"].as_str().unwrap() {
            "initialize" => say(&json!({"id": id, "result": {"userAgent": "argos/0.0.0"}})),
            "initialized" => {}
            "account/rateLimits/read" => match scenario.as_str() {
                "offline" => say(&error(
                    -32603,
                    "failed to fetch codex rate limits: error sending request for url (https://example.com)",
                )),
                "unknown-method" => say(&error(-32600, "Invalid request: unknown variant")),
                "broken" => println!("not json"),
                "closes" => exit(1),
                _ if session.exists() => {
                    let body = include_str!("../fixtures/codex/swapped.json");
                    let result: Value = serde_json::from_str(body).unwrap();
                    say(&json!({"id": id, "result": result}));
                }
                _ => say(&error(
                    -32600,
                    "codex account authentication required to read rate limits",
                )),
            },
            "account/login/start" => {
                let host = if scenario == "bad-address" {
                    "evil.example"
                } else {
                    "auth.openai.com"
                };
                let address = format!("https://{host}/oauth/authorize?state=made-up");
                say(
                    &json!({"id": id, "result": {"type": "chatgpt", "loginId": "this", "authUrl": address}}),
                );
                if scenario == "waits" {
                    continue;
                }
                // The end of an older attempt must not count.
                say(
                    &json!({"method": "account/login/completed", "params": {"loginId": "other", "success": false, "error": "x"}}),
                );
                let success = scenario != "refused";
                if success {
                    fs::write(&session, "").unwrap();
                }
                if scenario == "plain-text" {
                    fs::write(home.join("auth.json"), "{}").unwrap();
                }
                say(
                    &json!({"method": "account/login/completed", "params": {"loginId": "this", "success": success, "error": null}}),
                );
            }
            "account/read" if !session.exists() => {
                say(&json!({"id": id, "result": {"account": null, "requiresOpenaiAuth": true}}));
            }
            "account/read" => say(&json!({"id": id, "result": {
                "account": {"type": "chatgpt", "email": "someone@example.com", "planType": "plus"},
                "userId": if scenario == "no-user" { Value::Null } else { "user-1".into() },
                "requiresOpenaiAuth": true,
            }})),
            "account/logout" => {
                let _ = fs::remove_file(&session);
                say(&json!({"id": id, "result": {}}));
            }
            other => say(&error(-32600, &format!("unknown variant {other}"))),
        }
    }
}
