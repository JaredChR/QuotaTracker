import { defineConfig } from "astro/config";
import { readFileSync } from "node:fs";

// The public URL may include a project directory. Local builds have no canonical origin.
// Vercel gives its own without a scheme: https://vercel.com/docs/environment-variables/system-environment-variables (2026-12-27).
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const address = process.env.SITE_URL || (vercel && `https://${vercel}`);
const url = address ? new URL(address) : undefined;
if (url && (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)) {
  throw new Error("SITE_URL must be an HTTPS address without credentials, query or fragment.");
}

// Local previews send the headers of the first block, the one for every page.
const [policy = ""] = readFileSync(new URL("./public/_headers", import.meta.url), "utf8").split(/\r?\n\r?\n/);
const headers = Object.fromEntries([...policy.matchAll(/^  ([\w-]+): (.+?)\r?$/gm)].map(([, key, value]) => [key, value]));

export default defineConfig({
  ...(url && { site: url.origin, base: url.pathname }),
  i18n: { locales: ["es", "en"], defaultLocale: "es" },
  build: { inlineStylesheets: "never" },
  vite: { worker: { format: "es" }, build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
  server: ({ command }) => ({ port: 4321, ...(command === "preview" && { headers }) }),
});
