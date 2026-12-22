// Checks every design token pair used in wireframes.css against WCAG 2.2 AA.
import fs from "node:fs";
const css = fs.readFileSync(new URL("wireframes.css", import.meta.url), "utf8");
const parse = (l) => Object.fromEntries([...l.matchAll(/--(\w+):(#\w+)/g)].map((m) => [m[1], m[2].length === 4 ? "#" + [...m[2].slice(1)].map((c) => c + c).join("") : m[2]]));
const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
let bad = 0, n = 0;
for (const [theme, line] of [["light", css.split("\n")[0]], ["dark", css.split("\n")[1]]]) {
  const t = parse(line), pairs = [["on", "accent", 4.5]];
  for (const b of ["bg", "surface"]) { for (const f of ["text", "muted", "accent", "ok", "warn", "crit", "gone", "unk"]) pairs.push([f, b, 4.5]); pairs.push(["strong", b, 3]); }
  for (const [f, b, min] of pairs) { n++; const r = ratio(t[f], t[b]); if (r < min) { bad++; console.log("FAIL", theme, f, b, r.toFixed(2)); } }
}
console.log(`${n - bad}/${n} pairs pass`); process.exitCode = bad ? 1 : 0;
