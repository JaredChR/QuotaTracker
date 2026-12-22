// Fails when a crate depends on an internal crate that docs/architecture.md does not allow.
import { execFileSync } from "node:child_process";

const ALLOWED = {
  "core-domain": [],
  "app-core": ["core-domain"],
  storage: ["app-core", "core-domain"],
  secrets: ["app-core"],
  "cli-runner": [],
  providers: ["app-core", "cli-runner", "core-domain"],
  "statusline-bridge": ["core-domain"],
  "argos-desktop": ["app-core", "cli-runner", "core-domain", "providers", "secrets", "storage"],
};

const metadata = JSON.parse(
  execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], { encoding: "utf8" }),
);
const internal = new Set(metadata.packages.map((p) => p.name));
const problems = [];
for (const { name, dependencies } of metadata.packages) {
  if (!(name in ALLOWED)) problems.push(`${name}: not listed in the architecture`);
  for (const dep of dependencies)
    if (internal.has(dep.name) && !ALLOWED[name]?.includes(dep.name))
      problems.push(`${name} must not depend on ${dep.name}`);
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`Architecture OK: ${internal.size} crates`);
