//! Runs official CLIs without a shell, with deadlines and output limits.
//!
//! The only `unsafe` code is in the private `job` module (ADR-0011).
#![cfg(windows)]

mod environment;
mod job;
mod program;
mod runner;
mod text;

pub use program::{Program, UntrustedProgram};
pub use runner::{Command, Limits, Output, RunError, Runner, Session};
pub use text::strip_ansi;
