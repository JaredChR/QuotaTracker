// Builds the Windows installer, with the licences.
// Usage: node scripts/build-installer.mjs [target folder]
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const target = path.resolve(process.argv[2] ?? "target");
const inherit = { stdio: "inherit" };
const read = (file) => readFileSync(file, "utf8");
const versions = [
  /^version = "(.+)"/m.exec(read("Cargo.toml"))?.[1],
  JSON.parse(read("apps/desktop/package.json")).version,
  JSON.parse(read("apps/desktop/src-tauri/tauri.conf.json")).version,
  // Only in the workflow of a release.
  ...(process.env.GITHUB_REF_TYPE === "tag" ? [process.env.GITHUB_REF_NAME?.replace(/^v/, "")] : []),
];
if (new Set(versions).size !== 1) throw new Error(`The versions are not the same: ${versions.join(", ")}`);
const parts = "apps/desktop/src-tauri/bundle";
mkdirSync(parts, { recursive: true });
execFileSync(process.execPath, ["scripts/licenses.mjs", `${parts}/THIRD-PARTY-LICENSES.txt`], inherit);
// `pnpm` is a script on Windows, which only a shell starts.
execSync(
  `pnpm --dir apps/desktop tauri build --config src-tauri/tauri.bundle.json -- --locked --target-dir "${target}"`,
  inherit,
);
