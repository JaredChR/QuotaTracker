// Opens a release build and checks the real webview: content, IPC, CSP and blocked commands.
// Usage: node scripts/smoke-packaged.mjs <path to argos-desktop.exe> [screenshot.png | --start-only]
// --start-only checks that the app starts its webview and stays open. CI uses it because the debugging
// port does not answer on GitHub's Windows runners; the full check runs locally before each release.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [exe, option] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync(new URL("../apps/desktop/package.json", import.meta.url), "utf8"));
const startOnly = option === "--start-only";
const screenshot = startOnly ? undefined : option;
const port = 9333;
const data = mkdtempSync(path.join(tmpdir(), "argos-smoke-"));
const app = spawn(exe, [], {
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    WEBVIEW2_USER_DATA_FOLDER: path.join(data, "webview"),
    // Never the data of the user.
    ARGOS_DATA_DIR: data,
  },
});
let stage = "waiting for the webview";
const stop = (code) => {
  app.removeAllListeners("exit");
  spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
  process.exit(code);
};
app.on("exit", (code) => {
  console.error(`The app closed on its own with code ${code} while ${stage}`);
  process.exit(1);
});
// The first start of WebView2 on a clean machine is slow.
setTimeout(() => {
  console.error(`Timed out while ${stage}`);
  const { stdout } = spawnSync("tasklist", ["/FI", "IMAGENAME eq msedgewebview2.exe"], { encoding: "utf8" });
  console.error(stdout);
  stop(1);
}, 90_000);

if (startOnly) {
  await new Promise((r) => setTimeout(r, 15_000));
  const query = `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.pid} AND Name='msedgewebview2.exe'").Count`;
  const { stdout } = spawnSync("powershell", ["-NoProfile", "-Command", query], { encoding: "utf8" });
  const started = Number(stdout.trim()) > 0;
  console.log(started ? "The app started its webview and stayed open" : "The app has no webview process");
  stop(started ? 0 : 1);
}

let page;
while (!page) {
  await new Promise((r) => setTimeout(r, 300));
  const targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
  page = targets.find((t) => t.type === "page");
}
stage = "connecting to the page";
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
const pending = new Map();
let id = 0;
ws.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  pending.get(message.id)?.(message.result);
};
const call = (method, params = {}) =>
  new Promise((r) => {
    pending.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) =>
  (
    await call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      // DevTools bypasses the CSP for eval unless told otherwise.
      allowUnsafeEvalBlockedByCSP: false,
    })
  ).result.value;
const settle = (promise) =>
  `Promise.race([${promise}.then(() => "allowed", () => "blocked"), new Promise(r => setTimeout(r, 3000, "blocked"))])`;

stage = "checking the page";
// The accounts are the last thing to arrive. There are none, so the page offers to add one. A cold start can need
// several seconds.
for (let i = 0; i < 100 && !(await evaluate("document.querySelector('main button') !== null")); i++)
  await new Promise((r) => setTimeout(r, 200));
const text = String(await evaluate("document.body?.innerText"));
const checks = {
  "page has a heading": await evaluate("document.querySelector('h1')?.innerText.length > 0"),
  "version arrived through IPC":
    (await evaluate("window.__TAURI_INTERNALS__.invoke('app_info').then((info) => info.version)")) === version,
  "styles are applied": await evaluate("getComputedStyle(document.body).fontSize === '14px'"),
  "nothing overflows the window": await evaluate("document.documentElement.scrollHeight <= innerHeight"),
  "the theme follows the preference": await evaluate(`(async () => {
    const color = async (theme) => {
      await window.__TAURI_INTERNALS__.invoke("set_preferences", { preferences: { theme, language: "auto" } });
      await new Promise((r) => setTimeout(r, 500));
      return getComputedStyle(document.body).backgroundColor;
    };
    const [light, dark] = [await color("light"), await color("dark")];
    return light === "rgb(252, 252, 253)" && dark === "rgb(33, 34, 38)";
  })()`),
  "the window buttons maximize and restore": await evaluate(`(async () => {
    const press = async (index) => {
      document.querySelectorAll("[data-window-buttons] button")[index].click();
      await new Promise((r) => setTimeout(r, 600));
      return window.__TAURI_INTERNALS__.invoke("plugin:window|is_maximized", { label: "main" });
    };
    return (await press(1)) === true && (await press(1)) === false;
  })()`),
  "invalid preferences are refused":
    (await evaluate(
      settle("window.__TAURI_INTERNALS__.invoke('set_preferences', { preferences: { theme: 'x', language: 'en' } })"),
    )) === "blocked",
  "an account appears and disappears without a reload": await evaluate(`(async () => {
    const { invoke } = window.__TAURI_INTERNALS__;
    const shown = async (wanted) => {
      for (let i = 0; i < 30; i++) {
        if (document.body.innerText.includes("Smoke") === wanted) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    };
    const values = [{ limit: "weekly", percentLeft: 60, resetsAt: null }];
    const id = await invoke("add_manual_account", { provider: "manual", alias: "Smoke", values });
    const added = await shown(true);
    await invoke("delete_account", { id, anyway: false });
    return added && (await shown(false));
  })()`),
  "typed values are refused for an automatic provider":
    (await evaluate(
      settle(
        "window.__TAURI_INTERNALS__.invoke('add_manual_account', { provider: 'opencode-go', alias: 'x', values: [{ limit: 'weekly', percentLeft: 1, resetsAt: null }] })",
      ),
    )) === "blocked",
  "the page cannot change what starts with Windows":
    (await evaluate(settle("window.__TAURI_INTERNALS__.invoke('plugin:autostart|is_enabled')"))) === "blocked",
  "no account was asked for":
    (await evaluate("window.__TAURI_INTERNALS__.invoke('take_account').then(String)")) === "null",
  "commands of the popover are refused":
    (await evaluate(settle("window.__TAURI_INTERNALS__.invoke('hide_popover')"))) === "blocked",
  "network access is blocked": (await evaluate(settle("fetch('https://example.com')"))) === "blocked",
  "eval is blocked": await evaluate("(() => { try { window.eval('1'); return false } catch { return true } })()"),
  "unlisted command is blocked":
    (await evaluate(settle("window.__TAURI_INTERNALS__.invoke('plugin:app|version')"))) === "blocked",
};
console.log(text);
console.log(checks);
if (screenshot) {
  const { data } = await call("Page.captureScreenshot");
  writeFileSync(screenshot, Buffer.from(data, "base64"));
}
// A failed command answers with its error, which is not `false`.
stop(Object.values(checks).every((passed) => passed === true) ? 0 : 1);
