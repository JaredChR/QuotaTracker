#![allow(unsafe_code)]

use std::{ffi::c_void, ptr, slice};

use app_core::{InvalidSecret, Secret};
use windows_sys::Win32::{
    Foundation::{ERROR_CANCELLED, GetLastError, HWND},
    Security::Credentials::{
        CRED_PACK_GENERIC_CREDENTIALS, CREDUI_INFOW, CREDUIWIN_GENERIC,
        CredPackAuthenticationBufferW, CredUIPromptForWindowsCredentialsW,
        CredUnPackAuthenticationBufferW,
    },
    System::Com::CoTaskMemFree,
};
use zeroize::{Zeroize, Zeroizing};

use crate::wide;

/// Room for the longest credential plus the final zero, in UTF-16 units.
const PASSWORD_UNITS: usize = 2561;
/// Room for a name and for a domain, as documented by Windows.
const NAME_UNITS: usize = 514;

/// Translated texts of the prompt.
#[derive(Debug, Clone, Copy)]
pub struct PromptText<'a> {
    /// Title, for example the provider name.
    pub title: &'a str,
    /// What to enter and where to get it.
    pub message: &'a str,
    /// Shown in the user name field, so that only the credential has to be typed.
    pub account: &'a str,
}

/// The prompt did not produce a credential.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromptError {
    /// The user closed the prompt.
    Cancelled,
    /// The text cannot be a credential.
    Invalid(InvalidSecret),
    /// Windows could not show the prompt.
    System(u32),
}

/// Buffer allocated by Windows. It is cleared before it is released.
struct AuthBuffer {
    data: *mut c_void,
    len: u32,
}

impl Drop for AuthBuffer {
    fn drop(&mut self) {
        if self.data.is_null() {
            return;
        }
        // SAFETY: Windows allocated `len` bytes at `data` with the COM allocator and gave us ownership.
        unsafe {
            slice::from_raw_parts_mut(self.data.cast::<u8>(), self.len as usize).zeroize();
            CoTaskMemFree(self.data);
        }
    }
}

/// Shows the Windows credential prompt and waits for the user. The credential goes from Windows to this
/// process without passing through the webview. Call it from a thread that may block.
///
/// `parent` is the handle of the owner window, or zero.
///
/// # Errors
/// Fails when the user cancels, the text is not valid or Windows cannot show the prompt.
pub fn ask_for_secret(text: PromptText<'_>, parent: isize) -> Result<Secret, PromptError> {
    let (title, message) = (wide(text.title), wide(text.message));
    let known = pack_account(text.account)?;
    let info = CREDUI_INFOW {
        cbSize: u32::try_from(size_of::<CREDUI_INFOW>()).unwrap_or(0),
        hwndParent: parent as HWND,
        pszMessageText: message.as_ptr(),
        pszCaptionText: title.as_ptr(),
        hbmBanner: ptr::null_mut(),
    };
    let mut package = 0;
    let mut answer = AuthBuffer {
        data: ptr::null_mut(),
        len: 0,
    };
    // SAFETY: `info` and the texts live during the call, `known` has the length that is passed, and the
    // outputs are valid places. Windows gives us ownership of the answer buffer.
    let status = unsafe {
        CredUIPromptForWindowsCredentialsW(
            &raw const info,
            0,
            &raw mut package,
            known.as_ptr().cast(),
            u32::try_from(known.len()).unwrap_or(0),
            &raw mut answer.data,
            &raw mut answer.len,
            ptr::null_mut(),
            CREDUIWIN_GENERIC,
        )
    };
    match status {
        0 => unpack_password(&answer),
        ERROR_CANCELLED => Err(PromptError::Cancelled),
        code => Err(PromptError::System(code)),
    }
}

fn system_error() -> PromptError {
    // SAFETY: reads a thread-local value and has no requirements.
    PromptError::System(unsafe { GetLastError() })
}

fn pack_account(account: &str) -> Result<Vec<u8>, PromptError> {
    let (user, empty) = (wide(account), wide(""));
    let mut len = 0;
    // The first call only asks for the size, and reports it by failing.
    // SAFETY: the texts end in zero; a null buffer with length zero is the documented way to ask.
    unsafe {
        CredPackAuthenticationBufferW(
            CRED_PACK_GENERIC_CREDENTIALS,
            user.as_ptr(),
            empty.as_ptr(),
            ptr::null_mut(),
            &raw mut len,
        );
    }
    let mut buffer = vec![0_u8; len as usize];
    // SAFETY: as above, and `buffer` has exactly `len` bytes.
    let ok = unsafe {
        CredPackAuthenticationBufferW(
            CRED_PACK_GENERIC_CREDENTIALS,
            user.as_ptr(),
            empty.as_ptr(),
            buffer.as_mut_ptr(),
            &raw mut len,
        )
    };
    if ok == 0 {
        Err(system_error())
    } else {
        Ok(buffer)
    }
}

fn unpack_password(answer: &AuthBuffer) -> Result<Secret, PromptError> {
    let (mut user, mut domain) = ([0_u16; NAME_UNITS], [0_u16; NAME_UNITS]);
    let mut password = Zeroizing::new(vec![0_u16; PASSWORD_UNITS]);
    let units = |len: usize| u32::try_from(len).unwrap_or(0);
    let (mut user_len, mut domain_len) = (units(NAME_UNITS), units(NAME_UNITS));
    let mut password_len = units(PASSWORD_UNITS);
    // SAFETY: `answer` holds `len` bytes written by Windows, and each output has the length that is passed.
    let ok = unsafe {
        CredUnPackAuthenticationBufferW(
            0,
            answer.data,
            answer.len,
            user.as_mut_ptr(),
            &raw mut user_len,
            domain.as_mut_ptr(),
            &raw mut domain_len,
            password.as_mut_ptr(),
            &raw mut password_len,
        )
    };
    if ok == 0 {
        return Err(system_error());
    }
    let end = password
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(password.len());
    let text = Zeroizing::new(String::from_utf16_lossy(&password[..end]));
    Secret::new(&text).map_err(PromptError::Invalid)
}

#[cfg(test)]
mod tests {
    use windows_sys::Win32::System::Com::CoTaskMemAlloc;

    use super::*;

    /// Builds the answer that Windows gives after the user types `password`.
    fn answer(password: &str) -> AuthBuffer {
        let (user, password) = (wide("alias"), wide(password));
        let mut len = 0;
        // SAFETY: same contract as `pack_account`; the final buffer comes from the COM allocator.
        unsafe {
            let flags = CRED_PACK_GENERIC_CREDENTIALS;
            CredPackAuthenticationBufferW(
                flags,
                user.as_ptr(),
                password.as_ptr(),
                ptr::null_mut(),
                &raw mut len,
            );
            let data = CoTaskMemAlloc(len as usize);
            let ok = CredPackAuthenticationBufferW(
                flags,
                user.as_ptr(),
                password.as_ptr(),
                data.cast(),
                &raw mut len,
            );
            assert_ne!(ok, 0);
            AuthBuffer { data, len }
        }
    }

    #[test]
    fn the_typed_text_becomes_the_secret() {
        let long = "k".repeat(200);
        for (typed, expected) in [("key-1", "key-1"), (" key-ñ ", "key-ñ"), (&long, &long)] {
            assert_eq!(
                unpack_password(&answer(typed)).ok().unwrap().expose(),
                expected
            );
        }
        let empty = unpack_password(&answer("")).err();
        assert_eq!(empty, Some(PromptError::Invalid(InvalidSecret::Empty)));
    }

    #[test]
    fn account_names_with_symbols_can_be_shown() {
        let name: Vec<u8> = "Trabajo ñ 😀"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        let packed = pack_account("Trabajo ñ 😀").ok().unwrap();
        assert!(packed.windows(name.len()).any(|part| part == name));
    }
}
