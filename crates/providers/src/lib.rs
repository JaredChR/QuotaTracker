//! Provider adapters, one module per provider.

#[cfg(windows)]
mod antigravity;
#[cfg(windows)]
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
mod status_line;

#[cfg(windows)]
pub use antigravity::{ANTIGRAVITY, Antigravity};
#[cfg(windows)]
pub use claude::{CLAUDE, Claude};
#[cfg(windows)]
pub use cli::SignInError;
#[cfg(windows)]
pub use codex::{CODEX, Codex};
#[cfg(windows)]
pub use copilot::{COPILOT, Copilot};
pub use opencode_go::{OPENCODE_GO, OpenCodeGo};
pub use status_line::restore_status_line;
