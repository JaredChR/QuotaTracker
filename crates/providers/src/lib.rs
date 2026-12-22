//! Provider adapters, one module per provider.

#[cfg(windows)]
mod codex;
mod http;
mod opencode_go;

#[cfg(windows)]
pub use codex::{CODEX, Codex, SignInError};
pub use opencode_go::{OPENCODE_GO, OpenCodeGo};
