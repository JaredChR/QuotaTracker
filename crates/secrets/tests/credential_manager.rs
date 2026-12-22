//! Uses the real Windows store with random entries and made-up values. Every entry is deleted.
#![cfg(windows)]
#![allow(clippy::unwrap_used)] // Helpers of a test crate are not covered by `allow-unwrap-in-tests`.

use app_core::{Secret, SecretRef, SecretStore};
use secrets::CredentialManager;

/// Deletes the entry even if the test fails.
struct Entry(SecretRef);

impl Drop for Entry {
    fn drop(&mut self) {
        let result = CredentialManager.delete(self.0);
        // A second panic would hide the first one.
        if !std::thread::panicking() {
            result.unwrap();
        }
    }
}

fn read(entry: &Entry) -> Option<String> {
    CredentialManager
        .read(entry.0)
        .unwrap()
        .map(|s| s.expose().to_owned())
}

#[test]
fn entries_are_written_replaced_and_deleted() {
    let (a, b) = (Entry(SecretRef::random()), Entry(SecretRef::random()));
    assert_eq!(read(&a), None);
    CredentialManager
        .write(
            a.0,
            &Secret::new("first-ñ").unwrap_or_else(|_| unreachable!()),
        )
        .unwrap();
    CredentialManager
        .write(
            b.0,
            &Secret::new("other").unwrap_or_else(|_| unreachable!()),
        )
        .unwrap();
    CredentialManager
        .write(
            a.0,
            &Secret::new("second").unwrap_or_else(|_| unreachable!()),
        )
        .unwrap();
    assert_eq!(
        (read(&a).as_deref(), read(&b).as_deref()),
        (Some("second"), Some("other"))
    );
    CredentialManager.delete(a.0).unwrap();
    CredentialManager.delete(a.0).unwrap();
    assert_eq!((read(&a), read(&b).as_deref()), (None, Some("other")));
}

#[test]
fn the_longest_credential_fits() {
    let entry = Entry(SecretRef::random());
    let long = "k".repeat(2560);
    CredentialManager
        .write(
            entry.0,
            &Secret::new(&long).unwrap_or_else(|_| unreachable!()),
        )
        .unwrap();
    assert_eq!(read(&entry), Some(long));
}

/// Without the lock of the store, about one deletion in ten was undone by Windows.
#[test]
fn deleted_entries_do_not_come_back() {
    let threads: Vec<_> = (0..4)
        .map(|_| {
            std::thread::spawn(|| {
                let secret = Secret::new("other").ok().unwrap();
                let references: Vec<_> = (0..8).map(|_| SecretRef::random()).collect();
                for reference in &references {
                    CredentialManager.write(*reference, &secret).unwrap();
                    CredentialManager.delete(*reference).unwrap();
                }
                references
            })
        })
        .collect();
    for thread in threads {
        for reference in thread.join().unwrap() {
            assert!(CredentialManager.read(reference).unwrap().is_none());
        }
    }
}
