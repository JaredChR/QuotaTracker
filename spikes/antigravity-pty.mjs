// DISPOSABLE SPIKE - not production code. Runs agy inside a Windows pseudoconsole (ConPTY).
import path from "node:path"; import { createRequire } from "node:module"; import { spawnSync } from "node:child_process";
import { LOCAL, cleanEnv, redact, redactText, report } from "./lib.mjs";
const pty = createRequire(path.join(LOCAL, "pty/x.js"))("node-pty");
const exe = path.join(process.env.LOCALAPPDATA, "agy/bin/agy.exe");
const list = process.argv.length > 2 ? [process.argv.slice(2)] : [["--version"], ["usage", "--json"]];
for (const args of list) {
  const t0 = Date.now(); let out = "";
  const r = await new Promise((res) => {
    const p = pty.spawn(exe, args, { cols: 400, rows: 50, cwd: LOCAL, env: cleanEnv() });
    const timer = setTimeout(() => { spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"]); res({ timedOut: true }); }, +(process.env.SPIKE_TIMEOUT ?? 25000));
    p.onData((d) => (out += d)); p.onExit((e) => { clearTimeout(timer); res({ exit: e.exitCode }); });
  });
  const text = out.replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").trim();
  let json; try { json = redact(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1))); } catch {}
  report({ args, ...r, ms: Date.now() - t0, json, text: json ? undefined : redactText(text).slice(0, 6000) });
}
process.exit(0);
