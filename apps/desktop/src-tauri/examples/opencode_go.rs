//! Developer command: real `OpenCode Go` accounts through the real services, without the interface.
//! It has its own database in `.dev-data`. Keys are typed in the Windows prompt and are never printed.
//!
//! `cargo run -p argos-desktop --example opencode_go -- check | add <alias> | sync | remove <alias>`
#![allow(clippy::print_stdout)]

#[cfg(windows)]
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    use std::{path::Path, sync::Arc};

    use app_core::{
        AccountRepository, AccountService, Adapters, ProviderAdapter, SyncEngine, SystemClock,
    };
    use providers::OpenCodeGo;
    use secrets::CredentialManager;
    use storage::{Database, ProfileDirectories};
    use time::UtcDateTime;

    let data = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../.dev-data");
    let database = Database::open(
        &data.join("argos.sqlite"),
        &data.join("backups"),
        UtcDateTime::now(),
    )
    .await?;
    let adapter = Arc::new(
        OpenCodeGo::new(CredentialManager::DEVELOPER, Arc::new(SystemClock))
            .map_err(|e| format!("{e:?}"))?,
    );
    let adapters = Adapters::new([Arc::clone(&adapter) as Arc<dyn ProviderAdapter>]);
    let engine = Arc::new(SyncEngine::new(
        database.clone(),
        SystemClock,
        adapters,
        None,
    ));
    let service = AccountService {
        records: database.clone(),
        secrets: CredentialManager::DEVELOPER,
        profiles: ProfileDirectories::new(&data),
        sessions: Arc::clone(&engine),
    };

    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["add", alias] => add(&service, &adapter, alias).await?,
        // Proves the connection and the certificate check with a made-up key. "AuthExpired" is the good answer.
        ["check"] => {
            let made_up =
                app_core::Secret::new("argos-made-up-key").map_err(|e| format!("{e:?}"))?;
            println!(
                "answer to a made-up key: {:?}",
                adapter.verify(&made_up).await.map_err(|e| e.kind)
            );
        }
        ["sync"] => sync(&engine, &database).await?,
        ["remove", alias] => {
            let accounts = database.list_accounts().await?;
            let account = accounts
                .iter()
                .find(|a| a.alias.as_str() == alias)
                .ok_or("no account has this alias")?;
            let report = service
                .delete(account.id, app_core::Revocation::Required)
                .await?;
            println!(
                "{alias}: removed, credential deleted: {}",
                report.credential_deleted
            );
        }
        _ => println!("usage: check | add <alias> | sync | remove <alias>"),
    }
    database.close().await;
    Ok(())
}

#[cfg(windows)]
type Service = app_core::AccountService<
    storage::Database,
    secrets::CredentialManager,
    storage::ProfileDirectories,
    std::sync::Arc<Engine>,
>;
#[cfg(windows)]
type Engine = app_core::SyncEngine<storage::Database, app_core::SystemClock>;

#[cfg(windows)]
async fn add(
    service: &Service,
    adapter: &providers::OpenCodeGo<secrets::CredentialManager>,
    alias: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let new = app_core::NewAccount {
        provider_id: core_domain::ProviderId::new(providers::OPENCODE_GO)?,
        alias: core_domain::Alias::new(alias)?,
        color: "teal".into(),
    };
    let text = secrets::PromptText {
        title: "Argos",
        message: "Paste the OpenCode Go API key of this account.",
        account: alias,
    };
    let secret = secrets::ask_for_secret(text, 0).map_err(|e| format!("no key: {e:?}"))?;
    adapter
        .verify(&secret)
        .await
        .map_err(|e| format!("the key was not accepted: {:?}", e.kind))?;
    service
        .add_with_secret(new, &secret, time::UtcDateTime::now())
        .await?;
    println!("{alias}: added");
    Ok(())
}

#[cfg(windows)]
async fn sync(
    engine: &std::sync::Arc<Engine>,
    database: &storage::Database,
) -> Result<(), Box<dyn std::error::Error>> {
    use app_core::{AccountRepository, QuotaRepository, Trigger};

    let accounts = database.list_accounts().await?;
    let mut tasks = Vec::new();
    for account in &accounts {
        let (engine, id) = (std::sync::Arc::clone(engine), account.id);
        tasks.push(tokio::spawn(async move {
            engine.sync(id, Trigger::Manual).await
        }));
    }
    let mut outcomes = Vec::new();
    for task in tasks {
        outcomes.push(task.await?);
    }
    let measurements = database.latest_measurements().await?;
    for (account, outcome) in accounts.iter().zip(outcomes) {
        println!("{}: {outcome:?}", account.alias.as_str());
        for m in measurements.iter().filter(|m| m.account_id() == account.id) {
            let used = m.last_reading().known().and_then(|r| r.amounts().used);
            let used = used.map_or("unknown".into(), |a| {
                format!("{}% used", a.micros() / 1_000_000)
            });
            let reset = match m.reset() {
                core_domain::Known::Known(reset) => {
                    format!("resets {} UTC", reset.at.replace_nanosecond(0)?)
                }
                core_domain::Known::Unknown(reason) => format!("reset {}", reason.as_str()),
            };
            println!("  {:8} {used}, {reset}", m.window().key.as_str());
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn main() {}
