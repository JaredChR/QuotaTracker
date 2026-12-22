//! Real directories and a clock that stands still.
#![allow(dead_code)] // Each test program uses a part.

use std::{
    fs,
    path::{Path, PathBuf},
};

use app_core::{Account, Clock, ProfileError, ProfileStore};
use cli_runner::{Program, UntrustedProgram};
use core_domain::{AccountId, Alias, ProviderId};
use time::{UtcDateTime, macros::utc_datetime};

pub(crate) const NOW: UtcDateTime = utc_datetime!(2026-12-22 12:00);

pub(crate) struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> UtcDateTime {
        NOW
    }
}

pub(crate) struct Profiles(pub(crate) PathBuf);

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

pub(crate) fn account(provider: &str) -> Account {
    Account {
        id: AccountId::new(uuid::Uuid::new_v4()),
        provider_id: ProviderId::new(provider).unwrap(),
        alias: Alias::new("Example").unwrap(),
        color: "none".into(),
        secret_ref: None,
        identity_hash: None,
        paused: false,
        created_at: NOW,
    }
}

pub(crate) fn program(path: &str) -> Result<Program, UntrustedProgram> {
    let path = Path::new(path);
    Program::verify(path, &[path.parent().unwrap().to_owned()])
}
