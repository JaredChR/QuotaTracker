// Writes latest.json, the list that the app asks for new versions, next to a signed installer.
// Usage: node scripts/update-manifest.mjs <installer> <tag> <repository address> [public key]
// It refuses a signature that the published app would refuse: that would end the updates of every user.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [installer, tag, repository, otherKey] = process.argv.slice(2);
const config = JSON.parse(
  readFileSync(new URL("../apps/desktop/src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);
const version = tag.replace(/^v/, "");
const fail = (reason) => {
  console.error(reason);
  process.exit(1);
};
if (!otherKey && version !== config.version) fail(`The tag is ${tag} but the app is ${config.version}`);

// The format of minisign: https://jedisct1.github.io/minisign/
const lines = (text) => Buffer.from(text, "base64").toString("utf8").split("\n");
const signature = readFileSync(`${installer}.sig`, "utf8").trim();
const [, signed, comment, whole] = lines(signature);
const key = Buffer.from(lines(otherKey ?? config.plugins.updater.pubkey)[1], "base64");
const parts = Buffer.from(signed, "base64");
const publicKey = createPublicKey({
  key: { kty: "OKP", crv: "Ed25519", x: key.subarray(10).toString("base64url") },
  format: "jwk",
});
const hash = createHash("blake2b512").update(readFileSync(installer)).digest();
const trusted = comment.trim().replace(/^trusted comment: /, "");
if (parts.subarray(0, 2).toString() !== "ED" || !parts.subarray(2, 10).equals(key.subarray(2, 10)))
  fail("The installer is signed with another key");
if (!verify(null, hash, publicKey, parts.subarray(10))) fail("The signature is not of this installer");
const all = Buffer.concat([parts.subarray(10), Buffer.from(trusted)]);
if (!verify(null, all, publicKey, Buffer.from(whole, "base64"))) fail("The signed comment was changed");
if (!trusted.split("\t").includes(`version:${version}`)) fail(`The signature is not of version ${version}`);

const url = `${repository}/releases/download/${tag}/${encodeURIComponent(path.basename(installer))}`;
const manifest = {
  version,
  pub_date: new Date().toISOString(),
  platforms: { "windows-x86_64": { signature, url } },
};
const file = path.join(path.dirname(installer), "latest.json");
writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${file}: ${version}, ${url}`);
