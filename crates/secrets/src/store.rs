#![allow(unsafe_code)]

use std::{
    ptr, slice,
    sync::{Mutex, MutexGuard, PoisonError},
    thread,
    time::Duration,
};

use app_core::{Secret, SecretRef, SecretStore, SecretStoreError};
use windows_sys::Win32::{
    Foundation::{ERROR_ALREADY_EXISTS, ERROR_INVALID_DATA, ERROR_NOT_FOUND, GetLastError},
    Security::Credentials::{
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredEnumerateW,
        CredFree, CredReadW, CredWriteW,
    },
};
use zeroize::Zeroize;

use crate::wide;

/// Windows Credential Manager. Entries are visible there as `<purpose>/<random id>` and do not roam to
/// other computers. Entries of one purpose are invisible to the others.
#[derive(Debug, Clone, Copy)]
pub struct CredentialManager(&'static str);

impl CredentialManager {
    /// Accounts of the app.
    pub const APP: Self = Self("Argos account");
    /// Accounts of the developer commands.
    pub const DEVELOPER: Self = Self("Argos");
    /// Made-up values of automatic checks.
    pub const TEST: Self = Self("Argos test");

    /// A `SecretRef` is always a UUID, so this can never name an entry of another program.
    fn target(self, reference: SecretRef) -> Vec<u16> {
        wide(&format!("{}/{reference}", self.0))
    }
}

fn last_error() -> SecretStoreError {
    // SAFETY: reads a thread-local value and has no requirements.
    SecretStoreError(unsafe { GetLastError() })
}

/// Windows loses updates when two threads use the store at the same time: a deleted entry can come back
/// (ADR-0011). Every call holds this lock.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
/// Another program can cause the same loss, so the result is checked and the call repeated.
const ATTEMPTS: u32 = 5;
/// Longest name that Windows accepts, plus the final zero (`CRED_MAX_GENERIC_TARGET_NAME_LENGTH`).
const LONGEST_NAME: usize = 32_768;
/// A lost deletion shows up shortly after the call, not at once.
const SETTLE: Duration = Duration::from_millis(100);

fn lock() -> MutexGuard<'static, ()> {
    // The lock guards no data, so a panic elsewhere leaves nothing broken.
    ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner)
}

impl SecretStore for CredentialManager {
    fn write(&self, reference: SecretRef, secret: &Secret) -> Result<(), SecretStoreError> {
        let _guard = lock();
        let target = self.target(reference);
        for _ in 0..ATTEMPTS {
            write(&target, secret)?;
            if read(&target)?.is_some_and(|stored| stored.expose() == secret.expose()) {
                return Ok(());
            }
        }
        Err(SecretStoreError(ERROR_NOT_FOUND))
    }

    fn read(&self, reference: SecretRef) -> Result<Option<Secret>, SecretStoreError> {
        let _guard = lock();
        read(&self.target(reference))
    }

    /// Takes at least 100 ms, because it checks that the entry stays deleted.
    fn delete(&self, reference: SecretRef) -> Result<(), SecretStoreError> {
        let _guard = lock();
        let target = self.target(reference);
        for _ in 0..ATTEMPTS {
            delete(&target)?;
            thread::sleep(SETTLE);
            if !exists(&target)? {
                return Ok(());
            }
        }
        Err(SecretStoreError(ERROR_ALREADY_EXISTS))
    }

    fn list(&self) -> Result<Vec<SecretRef>, SecretStoreError> {
        let _guard = lock();
        let prefix = format!("{}/", self.0);
        Ok(names(&wide(&format!("{prefix}*")))?
            .iter()
            .filter_map(|name| SecretRef::parse(name.strip_prefix(&prefix)?))
            .collect())
    }
}

/// Names of the entries that match a filter.
fn names(filter: &[u16]) -> Result<Vec<String>, SecretStoreError> {
    let mut count = 0;
    let mut entries: *mut *mut CREDENTIALW = ptr::null_mut();
    // SAFETY: `filter` ends in zero and both outputs are valid places for the result.
    if unsafe { CredEnumerateW(filter.as_ptr(), 0, &raw mut count, &raw mut entries) } == 0 {
        let error = last_error();
        return if error.0 == ERROR_NOT_FOUND {
            Ok(Vec::new())
        } else {
            Err(error)
        };
    }
    // SAFETY: after a success `entries` points to `count` pointers to valid structures, all in one block
    // owned by us until `CredFree`. Each name ends in zero and each blob has the length next to it.
    // Nothing uses the memory after it is freed.
    unsafe {
        let names = slice::from_raw_parts(entries, count as usize)
            .iter()
            .map(|&entry| {
                let blob = (*entry).CredentialBlob;
                if !blob.is_null() {
                    slice::from_raw_parts_mut(blob, (*entry).CredentialBlobSize as usize).zeroize();
                }
                let name = (*entry).TargetName;
                let length = (0..LONGEST_NAME).take_while(|&i| *name.add(i) != 0).count();
                String::from_utf16_lossy(slice::from_raw_parts(name, length))
            })
            .collect();
        CredFree(entries.cast());
        Ok(names)
    }
}

/// An entry with a value that is not valid exists too.
fn exists(target: &[u16]) -> Result<bool, SecretStoreError> {
    match read(target) {
        Ok(secret) => Ok(secret.is_some()),
        Err(SecretStoreError(ERROR_INVALID_DATA)) => Ok(true),
        Err(error) => Err(error),
    }
}

fn write(target: &[u16], secret: &Secret) -> Result<(), SecretStoreError> {
    let mut user = wide("Argos");
    let bytes = secret.expose().as_bytes();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_ptr().cast_mut(),
        CredentialBlobSize: u32::try_from(bytes.len())
            .map_err(|_| SecretStoreError(ERROR_INVALID_DATA))?,
        CredentialBlob: bytes.as_ptr().cast_mut(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        UserName: user.as_mut_ptr(),
        ..Default::default()
    };
    // SAFETY: every pointer refers to a live buffer whose length or final zero is correct. Windows
    // only reads from them; the mutable pointers are an artefact of the C declaration.
    if unsafe { CredWriteW(&raw const credential, 0) } == 0 {
        return Err(last_error());
    }
    Ok(())
}

fn read(target: &[u16]) -> Result<Option<Secret>, SecretStoreError> {
    let mut credential: *mut CREDENTIALW = ptr::null_mut();
    // SAFETY: `target` ends in zero and `credential` is a valid place for the result.
    if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &raw mut credential) } == 0 {
        let error = last_error();
        return if error.0 == ERROR_NOT_FOUND {
            Ok(None)
        } else {
            Err(error)
        };
    }
    // SAFETY: after a success `credential` points to a structure owned by us until `CredFree`, and its
    // blob has `CredentialBlobSize` bytes, or is null when the size is zero. The slice does not
    // outlive the block, and nothing uses the memory after it is freed.
    let secret = unsafe {
        let (blob, len) = (
            (*credential).CredentialBlob,
            (*credential).CredentialBlobSize as usize,
        );
        let bytes: &mut [u8] = if blob.is_null() {
            &mut []
        } else {
            slice::from_raw_parts_mut(blob, len)
        };
        let secret = str::from_utf8(bytes)
            .ok()
            .and_then(|text| Secret::new(text).ok());
        bytes.zeroize();
        CredFree(credential.cast());
        secret
    };
    secret.map(Some).ok_or(SecretStoreError(ERROR_INVALID_DATA))
}

fn delete(target: &[u16]) -> Result<(), SecretStoreError> {
    // SAFETY: `target` ends in zero and lives during the call.
    if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
        let error = last_error();
        if error.0 != ERROR_NOT_FOUND {
            return Err(error);
        }
    }
    Ok(())
}
