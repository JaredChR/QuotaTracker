//! What the user chose about the interface.

use app_core::{SettingsRepository, StoreError};
use serde::{Deserialize, Serialize};

const THEME: &str = "theme";
const LANGUAGE: &str = "language";
const HOURS: &str = "hours24";

/// Colours of the windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ThemeChoice {
    /// Follows Windows.
    Auto,
    Light,
    #[default]
    Dark,
}

/// Language of the interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum LanguageChoice {
    #[default]
    Auto,
    En,
    Es,
}

/// A language that the app has texts for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Locale {
    En,
    Es,
}

/// Every preference of the interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(
    test,
    derive(ts_rs::TS),
    ts(export, export_to = "../../src/generated/")
)]
#[serde(deny_unknown_fields)]
pub(crate) struct Preferences {
    pub(crate) theme: ThemeChoice,
    pub(crate) language: LanguageChoice,
    /// Hours from 0 to 23 or with a. m. and p. m. `None` writes them as the language does.
    pub(crate) hours24: Option<bool>,
}

impl ThemeChoice {
    const ALL: [(Self, &str); 3] = [
        (Self::Auto, "auto"),
        (Self::Light, "light"),
        (Self::Dark, "dark"),
    ];

    /// `None` follows Windows.
    pub(crate) fn native(self) -> Option<tauri::Theme> {
        match self {
            Self::Auto => None,
            Self::Light => Some(tauri::Theme::Light),
            Self::Dark => Some(tauri::Theme::Dark),
        }
    }
}

const HOURS_ALL: [(Option<bool>, &str); 3] =
    [(None, "auto"), (Some(true), "24"), (Some(false), "12")];

impl LanguageChoice {
    const ALL: [(Self, &str); 3] = [(Self::Auto, "auto"), (Self::En, "en"), (Self::Es, "es")];

    /// The language to show. `system` is the tag of the first language of Windows, such as `es-MX`.
    pub(crate) fn resolve(self, system: Option<&str>) -> Locale {
        match self {
            Self::En => Locale::En,
            Self::Es => Locale::Es,
            Self::Auto => {
                let language = system
                    .and_then(|tag| tag.split(['-', '_']).next())
                    .unwrap_or_default();
                if language.eq_ignore_ascii_case("es") {
                    Locale::Es
                } else {
                    Locale::En
                }
            }
        }
    }
}

fn to_text<T: Copy + PartialEq>(all: &[(T, &'static str)], value: T) -> &'static str {
    all.iter()
        .find(|(v, _)| *v == value)
        .map_or("auto", |(_, text)| text)
}

fn from_text<T: Copy + Default>(all: &[(T, &'static str)], text: Option<&str>) -> T {
    all.iter()
        .find(|(_, t)| Some(*t) == text)
        .map_or_else(T::default, |(value, _)| *value)
}

/// Reads the preferences. A missing or damaged value is the default one.
pub(crate) async fn load(settings: &impl SettingsRepository) -> Result<Preferences, StoreError> {
    Ok(Preferences {
        theme: from_text(&ThemeChoice::ALL, settings.setting(THEME).await?.as_deref()),
        language: from_text(
            &LanguageChoice::ALL,
            settings.setting(LANGUAGE).await?.as_deref(),
        ),
        hours24: from_text(&HOURS_ALL, settings.setting(HOURS).await?.as_deref()),
    })
}

/// Writes the preferences.
pub(crate) async fn save(
    settings: &impl SettingsRepository,
    new: Preferences,
) -> Result<(), StoreError> {
    settings
        .set_setting(THEME, to_text(&ThemeChoice::ALL, new.theme))
        .await?;
    settings
        .set_setting(LANGUAGE, to_text(&LanguageChoice::ALL, new.language))
        .await?;
    settings
        .set_setting(HOURS, to_text(&HOURS_ALL, new.hours24))
        .await
}

#[cfg(test)]
mod tests {
    use std::{collections::HashMap, sync::Mutex};

    use super::*;

    #[derive(Default)]
    struct Memory(Mutex<HashMap<String, String>>);

    #[allow(clippy::unused_async_trait_impl)] // The fake answers at once.
    impl SettingsRepository for Memory {
        async fn setting(&self, key: &str) -> Result<Option<String>, StoreError> {
            Ok(self.0.lock().unwrap().get(key).cloned())
        }
        async fn set_setting(&self, key: &str, value: &str) -> Result<(), StoreError> {
            self.0.lock().unwrap().insert(key.into(), value.into());
            Ok(())
        }
    }

    #[tokio::test]
    async fn preferences_round_trip_and_survive_damage() {
        let memory = Memory::default();
        assert_eq!(load(&memory).await.unwrap(), Preferences::default());
        for (theme, _) in ThemeChoice::ALL {
            for (language, _) in LanguageChoice::ALL {
                for (hours24, _) in HOURS_ALL {
                    let chosen = Preferences {
                        theme,
                        language,
                        hours24,
                    };
                    save(&memory, chosen).await.unwrap();
                    assert_eq!(load(&memory).await.unwrap(), chosen);
                }
            }
        }
        memory.set_setting(THEME, "purple").await.unwrap();
        assert_eq!(load(&memory).await.unwrap().theme, ThemeChoice::Dark);
    }

    #[test]
    fn the_language_follows_windows_unless_chosen() {
        let auto = |tag| LanguageChoice::Auto.resolve(tag);
        assert_eq!(
            [auto(Some("es-MX")), auto(Some("ES")), auto(Some("es_419"))],
            [Locale::Es; 3]
        );
        assert_eq!(
            [
                auto(Some("en-US")),
                auto(Some("fr-FR")),
                auto(Some("est")),
                auto(None)
            ],
            [Locale::En; 4]
        );
        assert_eq!(LanguageChoice::En.resolve(Some("es-MX")), Locale::En);
    }

    #[test]
    fn unknown_input_is_refused() {
        for text in [
            r#"{"theme":"purple","language":"en"}"#,
            r#"{"theme":"dark"}"#,
            r#"{"theme":"dark","language":"en","x":1}"#,
        ] {
            assert!(serde_json::from_str::<Preferences>(text).is_err(), "{text}");
        }
    }
}
