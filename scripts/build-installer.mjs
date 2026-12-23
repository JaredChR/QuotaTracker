// Builds the Windows installer, with the licences.
// Usage: node scripts/build-installer.mjs [target folder]
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

const target = path.resolve(process.argv[2] ?? "target");
const inherit = { stdio: "inherit" };
const parts = "apps/desktop/src-tauri/bundle";
mkdirSync(parts, { recursive: true });
execFileSync(process.execPath, ["scripts/licenses.mjs", `${parts}/THIRD-PARTY-LICENSES.txt`], inherit);
// `pnpm` is a script on Windows, which only a shell starts.
execSync(
  `pnpm --dir apps/desktop tauri build --config src-tauri/tauri.bundle.json -- --locked --target-dir "${target}"`,
  inherit,
);
