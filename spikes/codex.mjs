// DISPOSABLE SPIKE - not production code. Usage: node codex.mjs <profile>
import fs from "node:fs"; import path from "node:path"; import readline from "node:readline";
import { LOCAL, start, killTree, redact, redactText, report } from "./lib.mjs";
const profile = process.argv[2] ?? "a";
const home = path.join(LOCAL, `codex-${profile}`);
fs.mkdirSync(home, { recursive: true });
const cfg = path.join(home, "config.toml");
if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, 'cli_auth_credentials_store = "keyring"\n');
const exe = path.join(process.env.APPDATA, "npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe");
const child = start(exe, ["app-server"], { env: { CODEX_HOME: home } });
const timer = setTimeout(() => { report({ profile, timedOut: true }); killTree(child); process.exit(1); }, 40000);
const pending = new Map(); let id = 0;
readline.createInterface({ input: child.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
const call = (method, params) => new Promise((r) => { const i = ++id; pending.set(i, r); send({ id: i, method, params }); });
const brief = (m) => m.error ? { error: { code: m.error.code, message: redactText(m.error.message) } } : redact(m.result);
const t0 = Date.now();
await call("initialize", { clientInfo: { name: "argos_spike", title: "Argos spike", version: "0.0.0" } });
send({ method: "initialized" });
const initMs = Date.now() - t0;
const account = await call("account/read", { refreshToken: false });
const first = await call("account/rateLimits/read");
const second = await call("account/rateLimits/read");
report({ profile, initMs, totalMs: Date.now() - t0, signedIn: !!account.result?.account, account: brief(account),
  rateLimits: brief(first), unchangedOnSecondRead: JSON.stringify(first.result?.rateLimits) === JSON.stringify(second.result?.rateLimits),
  plaintextAuthFile: fs.existsSync(path.join(home, "auth.json")) });
clearTimeout(timer); killTree(child); process.exit(0);
