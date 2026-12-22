import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./en.json";
import es from "./es.json";

export const resources = { en: { translation: en }, es: { translation: es } } as const;
export type Locale = keyof typeof resources;

export function pickLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "en" || language === "es") return language;
  }
  return "en";
}

export async function initI18n(locale: Locale): Promise<void> {
  document.documentElement.lang = locale;
  await i18next.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
}
