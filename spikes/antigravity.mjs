// DISPOSABLE SPIKE - not production code. Usage: node antigravity.mjs <version|usage>
import path from "node:path"; import { run, redact, redactText, report } from "./lib.mjs";
const exe = path.join(process.env.LOCALAPPDATA, "agy/bin/agy.exe");
const args = process.argv[2] === "version" ? ["--version"] : ["usage", "--json"];
const r = await run(exe, args, { timeoutMs: 20000 });
let json; try { json = redact(JSON.parse(r.out)); } catch {}
report({ args, exit: r.code, timedOut: r.timedOut, ms: r.ms, json,
  text: json ? undefined : redactText(r.out).slice(0, 600), stderr: redactText(r.err).slice(0, 600) });
