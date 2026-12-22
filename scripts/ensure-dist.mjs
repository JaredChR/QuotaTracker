// Tauri's compile-time macro needs the frontend folder to exist, even for lint and unit tests.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const dist = new URL("../apps/desktop/dist/", import.meta.url);
if (!existsSync(new URL("index.html", dist))) {
  mkdirSync(dist, { recursive: true });
  writeFileSync(new URL("index.html", dist), "<!doctype html><title>Placeholder</title>");
}
