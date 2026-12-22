// DISPOSABLE SPIKE - not production code. Claude Code status line command: keeps only rate_limits.
import fs from "node:fs"; import path from "node:path"; import { LOCAL } from "./lib.mjs";
try {
  const raw = fs.readFileSync(0, "utf8"); if (raw.length > 262144) throw 0;
  const rl = JSON.parse(raw).rate_limits ?? {}, windows = {};
  for (const k of ["five_hour", "seven_day"]) {
    const w = rl[k];
    if (Number.isFinite(w?.used_percentage) && w.used_percentage >= 0 && w.used_percentage <= 100)
      windows[k] = { used_percentage: w.used_percentage, resets_at: Number.isFinite(w.resets_at) ? w.resets_at : null };
  }
  if (Object.keys(windows).length) {
    const f = path.join(LOCAL, "claude-usage.json"), tmp = `${f}.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, observed_at: Math.floor(Date.now() / 1000), windows })); fs.renameSync(tmp, f);
    console.log(Object.entries(windows).map(([k, w]) => `${k} ${w.used_percentage}%`).join(" | "));
  } else console.log("waiting for rate limits");
} catch { console.log(""); }
