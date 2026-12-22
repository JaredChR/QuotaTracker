//! Texts of the native interface. They come from the same files as the texts of the windows.

use serde::Deserialize;

use crate::preferences::Locale;

/// Texts of the tray icon.
#[derive(Debug, Deserialize)]
pub(crate) struct Tray {
    pub(crate) open: String,
    pub(crate) quit: String,
}

#[derive(Deserialize)]
struct File {
    tray: Tray,
}

/// The texts for one language.
pub(crate) fn tray(locale: Locale) -> serde_json::Result<Tray> {
    let file = match locale {
        Locale::En => include_str!("../../src/i18n/en.json"),
        Locale::Es => include_str!("../../src/i18n/es.json"),
    };
    Ok(serde_json::from_str::<File>(file)?.tray)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_languages_have_the_tray_texts() {
        assert_eq!(tray(Locale::En).unwrap().quit, "Quit");
        assert_eq!(tray(Locale::Es).unwrap().quit, "Salir");
    }
}
