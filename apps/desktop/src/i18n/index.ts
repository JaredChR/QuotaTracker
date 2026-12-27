import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import type { Locale } from "../generated/Locale";
import en from "./en.json";
import es from "./es.json";

export const resources = { en: { translation: en }, es: { translation: es } } as const;
export type { Locale };

export function pickLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "en" || language === "es") return language;
  }
  return "en";
}

/**
 * The language for texts and formats. The choice of hours goes in the tag, as in `es-u-hc-h12`, so every date of
 * the app follows it. Without a choice, the language decides.
 */
const tagOf = (locale: Locale, hours24: boolean | null) =>
  hours24 === null ? locale : `${locale}-u-hc-${hours24 ? "h23" : "h12"}`;

export async function initI18n(locale: Locale, hours24: boolean | null = null): Promise<void> {
  document.documentElement.lang = locale;
  await i18next.use(initReactI18next).init({
    resources,
    lng: tagOf(locale, hours24),
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
}

export async function changeLocale(locale: Locale, hours24: boolean | null): Promise<void> {
  document.documentElement.lang = locale;
  await i18next.changeLanguage(tagOf(locale, hours24));
}
