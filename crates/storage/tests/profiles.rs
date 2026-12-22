//! Profile directories, including links that try to redirect a deletion.

#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use std::{fs, path::Path};

use app_core::{ProfileError, ProfileStore};
use core_domain::AccountId;
use storage::ProfileDirectories;
use tempfile::TempDir;

fn id() -> AccountId {
    AccountId::new(uuid::Uuid::new_v4())
}

/// Junctions need no administrator rights, so they are the realistic attack.
#[cfg(windows)]
fn link(link: &Path, target: &Path) {
    let status = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .args([link, target])
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap();
    assert!(status.success());
}

#[cfg(unix)]
fn link(link: &Path, target: &Path) {
    std::os::unix::fs::symlink(target, link).unwrap();
}

fn victim(dir: &TempDir) -> std::path::PathBuf {
    let victim = dir.path().join("victim");
    fs::create_dir(&victim).unwrap();
    fs::write(victim.join("photo.txt"), "keep").unwrap();
    victim
}

#[test]
fn profiles_are_separate_and_removal_is_repeatable() {
    let dir = TempDir::new().unwrap();
    let profiles = ProfileDirectories::new(dir.path());
    let (a, b) = (id(), id());
    profiles.remove(a).unwrap();
    let (path_a, path_b) = (profiles.create(a).unwrap(), profiles.create(b).unwrap());
    assert_eq!(profiles.create(a).unwrap(), path_a);
    fs::create_dir(path_a.join("codex")).unwrap();
    fs::write(path_a.join("codex/state"), "x").unwrap();
    profiles.remove(a).unwrap();
    profiles.remove(a).unwrap();
    assert!(!path_a.exists() && path_b.exists());
}

#[test]
fn a_link_inside_a_profile_does_not_reach_its_target() {
    let dir = TempDir::new().unwrap();
    let profiles = ProfileDirectories::new(dir.path());
    let (account, victim) = (id(), victim(&dir));
    let path = profiles.create(account).unwrap();
    link(&path.join("cache"), &victim);
    profiles.remove(account).unwrap();
    assert!(!path.exists());
    assert_eq!(
        fs::read_to_string(victim.join("photo.txt")).unwrap(),
        "keep"
    );
}

#[test]
fn a_profile_replaced_by_a_link_is_refused() {
    let dir = TempDir::new().unwrap();
    let profiles = ProfileDirectories::new(dir.path());
    let (account, victim) = (id(), victim(&dir));
    profiles.create(id()).unwrap();
    link(
        &dir.path().join("profiles").join(account.to_string()),
        &victim,
    );
    assert!(matches!(
        profiles.remove(account),
        Err(ProfileError::Unsafe)
    ));
    assert!(matches!(
        profiles.create(account),
        Err(ProfileError::Unsafe)
    ));
    assert!(victim.join("photo.txt").exists());
}

#[test]
fn a_linked_root_is_refused() {
    let dir = TempDir::new().unwrap();
    let account = id();
    let victim = victim(&dir);
    fs::create_dir(victim.join(account.to_string())).unwrap();
    link(&dir.path().join("profiles"), &victim);
    let profiles = ProfileDirectories::new(dir.path());
    assert!(matches!(
        profiles.remove(account),
        Err(ProfileError::Unsafe)
    ));
    assert!(matches!(
        profiles.create(account),
        Err(ProfileError::Unsafe)
    ));
    assert!(victim.join(account.to_string()).exists());
}
