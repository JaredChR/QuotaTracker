//! Developer command: checks the real `Codex` CLI without an account, a browser or quota.
//!
//! `cargo run -p providers --example codex`
#![allow(clippy::print_stdout)]

#[cfg(windows)]
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    use std::{fs, path::PathBuf, sync::Arc};

    use app_core::{Account, ProfileError, ProfileStore, ProviderAdapter, SystemClock};
    use core_domain::{AccountId, Alias, ProviderId};
    use providers::{CODEX, Codex};

    struct Profiles(PathBuf);

    impl ProfileStore for Profiles {
        fn create(&self, id: AccountId) -> Result<PathBuf, ProfileError> {
            let path = self.0.join(id.to_string());
            fs::create_dir_all(&path)?;
            Ok(path)
        }
        fn remove(&self, _: AccountId) -> Result<(), ProfileError> {
            Ok(())
        }
    }

    let dir = tempfile::TempDir::new()?;
    let codex = Codex::new(
        Profiles(dir.path().to_owned()),
        dir.path().to_owned(),
        Arc::new(SystemClock),
    )?;
    let account = Account {
        id: AccountId::new(uuid::Uuid::new_v4()),
        provider_id: ProviderId::new(CODEX)?,
        alias: Alias::new("check")?,
        color: "none".into(),
        secret_ref: None,
        identity_hash: None,
        paused: false,
        created_at: time::UtcDateTime::now(),
    };
    let limits = codex.fetch(&account).await.map(|list| list.len());
    println!("signed out, expected AuthExpired: {limits:?}");
    // The address is checked before it would be opened, so `Browser` means that it is a known page.
    let sign_in = codex.sign_in(account.id, |_| false).await;
    println!("sign-in page, expected Browser: {sign_in:?}");
    println!("sign out, expected Ok: {:?}", codex.revoke(&account).await);
    Ok(())
}

#[cfg(not(windows))]
fn main() {}
