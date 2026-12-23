//! Provider adapters, one module per provider.

#[cfg(windows)]
mod antigravity;
mod claude;
mod claude_settings;
#[cfg(windows)]
mod cli;
#[cfg(windows)]
mod codex;
#[cfg(windows)]
mod copilot;
mod http;
mod opencode_go;

#[cfg(windows)]
pub use antigravity::{ANTIGRAVITY, Antigravity};
pub use claude::{CLAUDE, Claude, StatusLineChange, StatusLineError};
#[cfg(windows)]
pub use cli::SignInError;
#[cfg(windows)]
pub use codex::{CODEX, Codex};
#[cfg(windows)]
pub use copilot::{COPILOT, Copilot};
pub use opencode_go::{OPENCODE_GO, OpenCodeGo};
