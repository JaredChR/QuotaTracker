//! Texts of the native interface. They come from the same files as the texts of the windows.

use serde::Deserialize;

use crate::preferences::Locale;

/// Every text that Rust shows.
#[derive(Debug, Deserialize)]
pub(crate) struct Texts {
    pub(crate) tray: Tray,
    pub(crate) prompt: Prompt,
}

/// Texts of the tray icon.
#[derive(Debug, Deserialize)]
pub(crate) struct Tray {
    pub(crate) open: String,
    pub(crate) quit: String,
}

/// Message of the Windows prompt, by provider.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Prompt {
    pub(crate) opencode_go: String,
}

/// The texts for one language.
pub(crate) fn load(locale: Locale) -> serde_json::Result<Texts> {
    serde_json::from_str(match locale {
        Locale::En => include_str!("../../src/i18n/en.json"),
        Locale::Es => include_str!("../../src/i18n/es.json"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_languages_have_the_native_texts() {
        let (en, es) = (load(Locale::En).unwrap(), load(Locale::Es).unwrap());
        assert_eq!(
            (en.tray.quit.as_str(), es.tray.quit.as_str()),
            ("Quit", "Salir")
        );
        assert_ne!(en.prompt.opencode_go, es.prompt.opencode_go);
    }
}
