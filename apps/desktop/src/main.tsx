import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { initI18n, pickLocale } from "./i18n";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

await initI18n(pickLocale(navigator.languages));
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
