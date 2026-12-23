// Writes the licences of every library inside the installer.
// Usage: node scripts/licenses.mjs <output.txt>
// Fails when a library has neither a licence text nor a known licence, so that nothing is left out in silence.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const TARGET = "x86_64-pc-windows-msvc";
const PROGRAMS = ["argos-desktop", "statusline-bridge"];
const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options });

/** Licence files of a package, whatever their exact name is. */
function texts(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f.name))
    .map((f) => readFileSync(path.join(folder, f.name), "utf8").replaceAll("\r\n", "\n").trim());
}

function rust() {
  const data = JSON.parse(
    run("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", TARGET]),
  );
  const packages = new Map(data.packages.map((p) => [p.id, p]));
  const nodes = new Map(data.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const queue = data.packages.filter((p) => PROGRAMS.includes(p.name)).map((p) => p.id);
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const { pkg, dep_kinds } of nodes.get(id).deps)
      // Tests and build scripts are not in the installer.
      if (dep_kinds.some(({ kind }) => kind === null)) queue.push(pkg);
  }
  return [...seen]
    .map((id) => packages.get(id))
    .filter((p) => p.source !== null)
    .map((p) => ({
      name: `${p.name} ${p.version}`,
      license: p.license ?? "",
      url: p.repository ?? "",
      texts: texts(path.dirname(p.manifest_path)),
    }));
}

function web() {
  // `pnpm` is a script on Windows, which only a shell starts. The arguments are constant.
  const text = run("pnpm --dir apps/desktop licenses list --prod --json", [], { shell: true });
  return Object.values(JSON.parse(text))
    .flat()
    .map((p) => ({
      name: `${p.name} ${p.versions.join(", ")}`,
      license: p.license,
      url: p.homepage ?? "",
      texts: p.paths.filter(existsSync).slice(0, 1).flatMap(texts),
    }));
}

/** Files that were copied into the project instead of installed. */
const copied = [
  {
    name: "@lobehub/icons-static-svg 1.107.0 (provider logos)",
    license: "MIT",
    url: "https://github.com/lobehub/lobe-icons",
    texts: texts("apps/desktop/src/logos"),
  },
];

const output = process.argv[2];
const all = [...rust(), ...web(), ...copied].sort((a, b) => a.name.localeCompare(b.name));
const unknown = all.filter((p) => p.texts.length === 0 && !p.license);
if (output === undefined || unknown.length > 0) {
  console.error(output === undefined ? "Give the output file" : `No licence: ${unknown.map((p) => p.name)}`);
  process.exit(1);
}
// Many libraries share the same text, so each text appears once.
const shared = new Map();
for (const p of all) for (const text of p.texts) shared.set(text, [...(shared.get(text) ?? []), p.name]);
const list = all.map((p) => `${p.name} | ${p.license || "see its text"} | ${p.url}`);
const bodies = [...shared].map(([text, names]) => `${"=".repeat(80)}\n${names.join("\n")}\n\n${text}`);
writeFileSync(
  output,
  `Argos includes these libraries.\n\n${list.join("\n")}\n\n${bodies.join("\n\n")}\n`.replaceAll("\n", "\r\n"),
);
console.log(`${all.length} libraries, ${all.filter((p) => p.texts.length === 0).length} without their own text`);
