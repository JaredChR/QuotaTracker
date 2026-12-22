//! Rebuilds the crate when only a migration changes.

fn main() {
    println!("cargo::rerun-if-changed=migrations");
}
