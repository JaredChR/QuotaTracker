// DISPOSABLE SPIKE - not production code.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOCAL = path.join(path.dirname(fileURLToPath(import.meta.url)), ".local");

const SECRET_ENV = /(TOKEN|API_KEY|SECRET|PASSWORD|CREDENTIAL)/i;
export function cleanEnv(extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !SECRET_ENV.test(k)));
  return { ...env, ...extra };
}

export function killTree(child) {
  if (child.pid && child.exitCode === null)
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
}

export function start(exe, args, { env = {}, cwd = LOCAL, stdin = "pipe" } = {}) {
  return spawn(exe, args, { env: cleanEnv(env), cwd, windowsHide: true, stdio: [stdin, "pipe", "pipe"] });
}

export function run(exe, args, { timeoutMs = 20000, ...opts } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = start(exe, args, { stdin: "ignore", ...opts });
    let out = "", err = "", timedOut = false;
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: null, error: e.code, out, err, ms: Date.now() - t0 }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, timedOut, out, err, ms: Date.now() - t0 }); });
  });
}

const SAFE_STRING_KEYS = /^(planType|limitId|limitName|resetDate|resetsAt|resetAt|resets_at|reset_time|resetTime|type|status|unit|window|name|label|group|kind|period|id|description|response|window|reset_time|rateLimitReachedType|version|authType|host)$/;
/** Keep structure, numbers and booleans; hide every string that is not a known safe field. */
export function redact(v, key = "") {
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [redactText(k), redact(x, k)]));
  if (typeof v === "string") return SAFE_STRING_KEYS.test(key) ? redactText(v) : `<string:${v.length}>`;
  return v;
}
export function redactText(s) {
  return String(s)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
    .replace(/\b(gh[a-z]_|github_pat_|sk-|ya29\.|eyJ)[\w.-]+/g, "<token>")
    .replace(/[A-Za-z]:\\Users\\[^\\\s"]+/g, "<home>");
}
export const report = (o) => console.log(JSON.stringify(o, null, 2));
