//! Undoes what versions before 0.1.0 changed for `Claude`: they put a program of this app into the status line of
//! Claude Code (ADR-0004, replaced by ADR-0019).

use std::{
    fs, io,
    path::{Path, PathBuf},
};

use serde::Deserialize;
use serde_json::Value;

use crate::claude_settings::Settings;

const BINDING: &str = "binding.json";
/// Next to the settings and not in the data of this app: it can hold keys of the user, as the settings can.
const BACKUP: &str = "settings.json.argos-backup";

/// What those versions wrote to undo the change.
#[derive(Deserialize)]
struct Binding {
    settings: PathBuf,
    /// The text of the previous value.
    before: Option<String>,
    after: String,
    /// There was no settings file.
    created: bool,
}

/// Puts back the status line that the user had and deletes the old files. A status line that the user changed
/// meanwhile stays. Without that change it does nothing.
///
/// # Errors
/// Fails when the settings cannot be read or changed. Everything stays, so that it can be tried again.
pub fn restore_status_line(data: &Path) -> io::Result<()> {
    let dir = data.join("bridge");
    if let Some(bytes) = read(&dir.join(BINDING))? {
        restore(&serde_json::from_slice(&bytes)?)?;
        // Last, because the rest cannot be undone without it.
        remove(&dir.join(BINDING))?;
    }
    // A session that is still open can be running the program. The next start tries again.
    match fs::remove_dir_all(&dir) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Puts the previous status line back, if the current one is still of this app.
fn restore(binding: &Binding) -> io::Result<()> {
    let strange = || io::Error::from(io::ErrorKind::InvalidData);
    let backup_file = backup_of(&binding.settings);
    let Some(bytes) = read(&binding.settings)? else {
        return remove(&backup_file);
    };
    let text = String::from_utf8(bytes).map_err(|_| strange())?;
    let current = Settings::parse(&text).ok_or_else(strange)?;
    if current
        .status_line()
        .is_some_and(|value| same(value, &binding.after))
    {
        let backup = read(&backup_file)?;
        let untouched = backup.filter(|bytes| {
            std::str::from_utf8(bytes)
                .ok()
                .and_then(Settings::parse)
                .is_some_and(|old| old.with_status_line(&binding.after) == text)
        });
        let created = binding.created
            && Settings::parse("{}")
                .is_some_and(|new| new.with_status_line(&binding.after) == text);
        if created {
            fs::remove_file(&binding.settings)?;
        } else {
            let new = untouched.unwrap_or_else(|| {
                match &binding.before {
                    Some(before) => current.with_status_line(before),
                    None => current.without_status_line(),
                }
                .into_bytes()
            });
            write(&binding.settings, &new)?;
        }
    }
    remove(&backup_file)
}

/// Claude Code may write its settings again with another layout.
fn same(a: &str, b: &str) -> bool {
    let value = |text| serde_json::from_str::<Value>(text).ok();
    value(a).is_some() && value(a) == value(b)
}

fn backup_of(settings: &Path) -> PathBuf {
    settings.with_file_name(BACKUP)
}

/// `None` when there is no file.
fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Replaces a file at once, so that nobody reads half of it.
fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".argos-tmp");
    let temporary = PathBuf::from(temporary);
    let result = fs::write(&temporary, bytes).and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tempfile::TempDir;

    use super::*;

    const AFTER: &str = r#"{"command":"C:/x/statusline-bridge.exe","type":"command"}"#;

    /// The files as those versions left them.
    fn connected(before: Option<&str>) -> (TempDir, PathBuf) {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("settings.json");
        let old = Settings::parse(before.unwrap_or("{}")).unwrap();
        fs::write(&file, old.with_status_line(AFTER)).unwrap();
        if let Some(before) = before {
            fs::write(backup_of(&file), before).unwrap();
        }
        let binding = json!({
            "command": null,
            "settings": file,
            "before": old.status_line(),
            "after": AFTER,
            "created": before.is_none(),
        });
        fs::create_dir(dir.path().join("bridge")).unwrap();
        for (name, text) in [
            (BINDING, binding.to_string()),
            ("usage.json", String::new()),
            ("statusline-bridge.exe", String::new()),
        ] {
            fs::write(dir.path().join("bridge").join(name), text).unwrap();
        }
        (dir, file)
    }

    #[test]
    fn the_file_is_restored_byte_for_byte() {
        for before in [
            None,
            Some("{}"),
            Some(" { } \r\n"),
            Some("{\r\n    \"theme\" : \"dark\"\r\n}"),
            Some(
                r#"{"statusLine":{ "command":"echo \"$x\"", "type":"command","padding":0},"a":1}"#,
            ),
        ] {
            let (dir, file) = connected(before);
            restore_status_line(dir.path()).unwrap();
            assert_eq!(fs::read_to_string(&file).ok().as_deref(), before);
            let left = fs::read_dir(dir.path()).unwrap().count();
            assert_eq!(left, usize::from(before.is_some()));
            // Also when there is nothing to do.
            restore_status_line(dir.path()).unwrap();
        }
    }

    #[test]
    fn what_the_user_changed_meanwhile_stays() {
        // Another setting.
        let (dir, file) = connected(Some("{\n  \"a\": 1\n}"));
        let text = fs::read_to_string(&file).unwrap();
        fs::write(&file, text.replace("\"a\": 1", "\"a\": 2")).unwrap();
        restore_status_line(dir.path()).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "{\n  \"a\": 2\n}");
        // The status line itself.
        let (dir, file) = connected(Some("{}"));
        let mine = r#"{"statusLine":{"type":"command","command":"new"}}"#;
        fs::write(&file, mine).unwrap();
        restore_status_line(dir.path()).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), mine);
    }

    #[test]
    fn a_file_that_is_not_understood_is_tried_again_later() {
        let (dir, file) = connected(Some("{}"));
        let text = fs::read_to_string(&file).unwrap();
        fs::write(&file, format!("{text}broken")).unwrap();
        assert!(restore_status_line(dir.path()).is_err());
        assert!(fs::read_to_string(&file).unwrap().ends_with("broken"));
        assert!(dir.path().join("bridge/statusline-bridge.exe").exists());
        fs::write(&file, text).unwrap();
        restore_status_line(dir.path()).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "{}");
    }
}
