//! Runs `<program> --version` in the clean environment, to check that a real CLI works in it.
//! It uses no account and no quota. Usage: `cargo run -p cli-runner --example version -- <path>`
#![allow(clippy::print_stdout)]

#[cfg(windows)]
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    use cli_runner::{Command, Limits, Program, Runner, strip_ansi};

    let path = std::path::PathBuf::from(std::env::args_os().nth(1).ok_or("missing path")?)
        .canonicalize()?;
    let folder = path.parent().ok_or("missing folder")?.to_owned();
    let program = Program::verify(&path, &[folder])?;
    let runner = Runner::new(std::env::temp_dir(), Limits::default());
    let start = std::time::Instant::now();
    let output = runner
        .run(Command {
            program: &program,
            args: &["--version"],
            env: &[],
        })
        .await?;
    let text = strip_ansi(&String::from_utf8_lossy(&output.stdout));
    println!(
        "code {:?} in {:?}: {}",
        output.code,
        start.elapsed(),
        text.trim()
    );
    Ok(())
}

#[cfg(not(windows))]
fn main() {}
