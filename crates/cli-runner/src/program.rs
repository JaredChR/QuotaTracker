use std::path::{Component, Path, PathBuf, Prefix};

/// An executable that passed the checks in [`Program::verify`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Program(PathBuf);

/// Why an executable is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum UntrustedProgram {
    /// There is no such file.
    #[error("the program does not exist")]
    Missing,
    /// It is a script or shim, which would need a shell.
    #[error("the program is not a native executable")]
    NotNative,
    /// It is outside the known install locations, or on a network drive.
    #[error("the program is not in a known install location")]
    UnknownLocation,
}

impl Program {
    /// Accepts a native executable inside one of `locations`, after resolving every link.
    ///
    /// # Errors
    /// Fails when the file is missing, is not an `.exe` or is somewhere else.
    pub fn verify(path: &Path, locations: &[PathBuf]) -> Result<Self, UntrustedProgram> {
        if !path.is_absolute() {
            return Err(UntrustedProgram::UnknownLocation);
        }
        let real = path.canonicalize().map_err(|_| UntrustedProgram::Missing)?;
        if !real.is_file() {
            return Err(UntrustedProgram::Missing);
        }
        if !real
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        {
            return Err(UntrustedProgram::NotNative);
        }
        let local = matches!(
            real.components().next(),
            Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::VerbatimDisk(_) | Prefix::Disk(_))
        );
        let known = locations
            .iter()
            .filter_map(|l| l.canonicalize().ok())
            .any(|l| real.starts_with(l));
        if !local || !known {
            return Err(UntrustedProgram::UnknownLocation);
        }
        Ok(Self(real))
    }

    /// The resolved path, to show it to the user and to notice when it changes.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.0
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn only_native_programs_in_known_places_are_accepted() {
        let dir = tempfile::TempDir::new().unwrap();
        let (good, other) = (dir.path().join("good"), dir.path().join("good-evil"));
        for folder in [&good, &other] {
            fs::create_dir(folder).unwrap();
            for name in ["tool.exe", "tool.cmd", "tool.ps1"] {
                fs::write(folder.join(name), "").unwrap();
            }
        }
        let known = [good.clone(), dir.path().join("missing")];
        let check = |path: &Path| Program::verify(path, &known).err();
        assert_eq!(check(&good.join("tool.exe")), None);
        assert_eq!(
            check(&good.join("tool.cmd")),
            Some(UntrustedProgram::NotNative)
        );
        assert_eq!(
            check(&good.join("tool.ps1")),
            Some(UntrustedProgram::NotNative)
        );
        assert_eq!(
            check(&good.join("none.exe")),
            Some(UntrustedProgram::Missing)
        );
        assert_eq!(check(&good), Some(UntrustedProgram::Missing));
        assert_eq!(
            check(&other.join("tool.exe")),
            Some(UntrustedProgram::UnknownLocation)
        );
        assert_eq!(
            check(&good.join("../good-evil/tool.exe")),
            Some(UntrustedProgram::UnknownLocation)
        );
        assert_eq!(
            check(Path::new("tool.exe")),
            Some(UntrustedProgram::UnknownLocation)
        );
    }
}
