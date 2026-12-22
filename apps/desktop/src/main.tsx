import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import type { Appearance } from "./generated/Appearance";
import { initI18n, pickLocale } from "./i18n";
import { getPreferences } from "./ipc";
import { Popover } from "./Popover";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

const appearance = await getPreferences().catch((): Appearance => ({
  preferences: { theme: "dark", language: "auto" },
  locale: pickLocale(navigator.languages),
}));
await initI18n(appearance.locale);
createRoot(root).render(
  <StrictMode>
    {location.hash === "#popover" ? <Popover /> : <App initial={appearance.preferences} />}
  </StrictMode>,
);
