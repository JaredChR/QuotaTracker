//! Access to the operating system credential store, and the native prompt that fills it.
//!
//! This is the only crate that may use `unsafe`, because Windows offers no safe API for this (ADR-0011).
#![cfg(windows)]

mod prompt;
mod store;

pub use prompt::{PromptError, PromptText, ask_for_secret};
pub use store::CredentialManager;

/// UTF-16 with a final zero, as Windows expects.
fn wide(text: &str) -> Vec<u16> {
    // A zero inside would silently cut the text.
    text.chars()
        .filter(|c| *c != '\0')
        .collect::<String>()
        .encode_utf16()
        .chain([0])
        .collect()
}
