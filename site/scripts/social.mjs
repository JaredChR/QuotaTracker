// Makes the picture that a shared link shows, from the top of the real page. Run it after a change of that part:
//   pnpm build, pnpm preview, and then `node scripts/social.mjs`. `CHROME` is the browser, if it is somewhere else.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const page = process.argv[2] ?? "http://localhost:4321";
const port = 19533;
const chrome = spawn(
  process.env.CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "argos-social-"))}`, "--no-first-run", "about:blank"],
  { stdio: "ignore" },
);

// Nothing that looks like a button, because in a picture it cannot be pressed.
const CSS = `
  .top nav, .tools, .actions, .terms, .skip, .app { display: none !important }
  .top { padding-block: 40px 0 !important }
  .hero { height: 540px; padding-block: 0 !important }
  .intro .lead { margin-bottom: 0 !important; font-size: 23px !important }
  h1 { font-size: 66px !important }
  .orbit { width: 88% !important }
  body { height: 630px; overflow: hidden }`;

try {
  let tab;
  for (let i = 0; i < 150 && !tab; i++) {
    await sleep(200);
    const tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    tab = tabs.find(({ type }) => type === "page");
  }
  if (!tab) throw new Error("The browser did not start.");
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  const waiting = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result } = JSON.parse(data);
    waiting.get(id)?.(result);
  };
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++last, resolve);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  for (const [lang, path] of [["es", "/"], ["en", "/en/"]]) {
    const { errorText } = await call("Page.navigate", { url: page.replace(/\/$/, "") + path });
    if (errorText) throw new Error(`${page} does not answer: ${errorText}`);
    await sleep(1500);
    const { frameTree } = await call("Page.getFrameTree");
    const { styleSheetId } = await call("DOM.enable").then(() => call("CSS.enable")).then(() =>
      call("CSS.createStyleSheet", { frameId: frameTree.frame.id }));
    await call("CSS.setStyleSheetText", { styleSheetId, text: CSS });
    // The eye needs a moment to load and to come to rest.
    await sleep(4000);
    const { data } = await call("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    const file = new URL(`../public/social-${lang}.jpg`, import.meta.url);
    writeFileSync(file, Buffer.from(data, "base64"));
    console.log(file.pathname);
  }
  socket.close();
} finally {
  chrome.kill();
}
