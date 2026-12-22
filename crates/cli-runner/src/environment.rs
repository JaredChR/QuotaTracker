use std::{
    env,
    ffi::OsString,
    path::{Path, PathBuf},
};

/// Variables that a CLI needs to work. Everything else, such as tokens in `*_TOKEN`, stays out.
const ALLOWED: [&str; 11] = [
    "SystemRoot",
    "SystemDrive",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
];

/// The environment of every child process, before the variables of its adapter.
pub(crate) fn clean() -> Vec<(OsString, OsString)> {
    let mut variables: Vec<(OsString, OsString)> = ALLOWED
        .iter()
        .filter_map(|name| Some(((*name).into(), env::var_os(name)?)))
        .collect();
    if let Some(root) = env::var_os("SystemRoot") {
        variables.push(("PATH".into(), system_path(Path::new(&root))));
    }
    variables
}

/// Only Windows folders, so that a CLI cannot find other tools of the user, such as `gh`.
fn system_path(root: &Path) -> OsString {
    let system = root.join("System32");
    let folders: [PathBuf; 4] = [
        system.clone(),
        root.to_owned(),
        system.join("Wbem"),
        system.join("WindowsPowerShell").join("v1.0"),
    ];
    env::join_paths(folders).unwrap_or_default()
}
