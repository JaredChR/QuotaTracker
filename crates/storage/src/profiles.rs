use std::{
    fs, io,
    path::{Path, PathBuf},
};

use app_core::{ProfileError, ProfileStore};
use core_domain::AccountId;

/// Profile directories under `<data>/profiles/<account id>`.
#[derive(Debug, Clone)]
pub struct ProfileDirectories {
    root: PathBuf,
}

impl ProfileDirectories {
    /// Uses `data_dir`, which must belong to this app.
    #[must_use]
    pub fn new(data_dir: &Path) -> Self {
        Self {
            root: data_dir.join("profiles"),
        }
    }
}

impl ProfileStore for ProfileDirectories {
    fn create(&self, id: AccountId) -> Result<PathBuf, ProfileError> {
        let path = self.root.join(id.to_string());
        fs::create_dir_all(&self.root)?;
        is_plain_directory(&self.root)?;
        if !is_plain_directory(&path)? {
            fs::create_dir(&path)?;
        }
        Ok(path)
    }

    fn remove(&self, id: AccountId) -> Result<(), ProfileError> {
        let path = self.root.join(id.to_string());
        // A link here would send the deletion to a directory of someone else. Links further inside are
        // safe: the standard library deletes the link and not its target.
        if is_plain_directory(&self.root)? && is_plain_directory(&path)? {
            remove_all(&path)?;
        }
        Ok(())
    }
}

/// Windows keeps the files of a program for a moment after it ends.
fn remove_all(path: &Path) -> io::Result<()> {
    let mut tries = 0;
    loop {
        match fs::remove_dir_all(path) {
            Err(error) if tries < 20 && error.kind() != io::ErrorKind::NotFound => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            result => return result,
        }
    }
}

/// `false` when nothing exists there. Fails for files, symbolic links and junctions.
fn is_plain_directory(path: &Path) -> Result<bool, ProfileError> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() && !meta.is_symlink() => Ok(true),
        Ok(_) => Err(ProfileError::Unsafe),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}
