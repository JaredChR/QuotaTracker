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
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree,
        CredReadW, CredWriteW,
    },
};
use zeroize::Zeroize;

use crate::wide;

/// Windows Credential Manager. Entries are visible there as `Cupo/<random id>` and do not roam to
/// other computers.
#[derive(Debug, Clone, Copy, Default)]
pub struct CredentialManager;

/// A `SecretRef` is always a UUID, so this can never name an entry of another program.
fn target(reference: SecretRef) -> Vec<u16> {
    wide(&format!("Cupo/{reference}"))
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
/// A lost deletion shows up shortly after the call, not at once.
const SETTLE: Duration = Duration::from_millis(100);

fn lock() -> MutexGuard<'static, ()> {
    // The lock guards no data, so a panic elsewhere leaves nothing broken.
    ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner)
}

impl SecretStore for CredentialManager {
    fn write(&self, reference: SecretRef, secret: &Secret) -> Result<(), SecretStoreError> {
        let _guard = lock();
        for _ in 0..ATTEMPTS {
            write(reference, secret)?;
            if read(reference)?.is_some_and(|stored| stored.expose() == secret.expose()) {
                return Ok(());
            }
        }
        Err(SecretStoreError(ERROR_NOT_FOUND))
    }

    fn read(&self, reference: SecretRef) -> Result<Option<Secret>, SecretStoreError> {
        let _guard = lock();
        read(reference)
    }

    /// Takes at least 100 ms, because it checks that the entry stays deleted.
    fn delete(&self, reference: SecretRef) -> Result<(), SecretStoreError> {
        let _guard = lock();
        for _ in 0..ATTEMPTS {
            delete(reference)?;
            thread::sleep(SETTLE);
            if !exists(reference)? {
                return Ok(());
            }
        }
        Err(SecretStoreError(ERROR_ALREADY_EXISTS))
    }
}

/// An entry with a value that is not valid exists too.
fn exists(reference: SecretRef) -> Result<bool, SecretStoreError> {
    match read(reference) {
        Ok(secret) => Ok(secret.is_some()),
        Err(SecretStoreError(ERROR_INVALID_DATA)) => Ok(true),
        Err(error) => Err(error),
    }
}

fn write(reference: SecretRef, secret: &Secret) -> Result<(), SecretStoreError> {
    let mut target = target(reference);
    let mut user = wide("Cupo");
    let bytes = secret.expose().as_bytes();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_mut_ptr(),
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

fn read(reference: SecretRef) -> Result<Option<Secret>, SecretStoreError> {
    let target = target(reference);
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

fn delete(reference: SecretRef) -> Result<(), SecretStoreError> {
    let target = target(reference);
    // SAFETY: `target` ends in zero and lives during the call.
    if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
        let error = last_error();
        if error.0 != ERROR_NOT_FOUND {
            return Err(error);
        }
    }
    Ok(())
}
