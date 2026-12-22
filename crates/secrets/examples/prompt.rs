//! Shows the native prompt for a manual check. Enter a made-up value: only its length is printed.
#![allow(clippy::print_stdout)]

#[cfg(windows)]
fn main() {
    let text = secrets::PromptText {
        title: "Argos",
        message: "Manual check. Enter any made-up value, never a real key.",
        account: "Example account",
    };
    match secrets::ask_for_secret(text, 0) {
        Ok(secret) => println!("received {} bytes", secret.expose().len()),
        Err(error) => println!("no credential: {error:?}"),
    }
}

#[cfg(not(windows))]
fn main() {}
