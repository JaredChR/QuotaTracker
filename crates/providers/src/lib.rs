//! Provider adapters, one module per provider.

mod http;
mod opencode_go;

pub use opencode_go::{OPENCODE_GO, OpenCodeGo};
