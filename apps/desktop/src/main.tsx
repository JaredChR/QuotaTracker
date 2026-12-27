import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import type { Appearance } from "./generated/Appearance";
import { initI18n, pickLocale } from "./i18n";
import { getPreferences } from "./ipc";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

const popover = location.hash === "#popover";
// Each window loads only its own code, while it waits for the preferences.
const page = popover ? import("./Popover") : import("./App");
const appearance = await getPreferences().catch((): Appearance => ({
  preferences: { theme: "dark", language: "auto", hours24: null },
  locale: pickLocale(navigator.languages),
}));
await initI18n(appearance.locale, appearance.preferences.hours24);
const loaded = await page;
createRoot(root).render(
  <StrictMode>
    {"Popover" in loaded ? <loaded.Popover /> : <loaded.App initial={appearance.preferences} />}
  </StrictMode>,
);
