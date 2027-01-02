// Run with: node --test apps/desktop/phone/test/logic.mjs
// The name has no ".test." so that Vitest does not collect a node:test file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const file = (name) => readFileSync(new URL(`../${name}`, import.meta.url));
const context = { Intl, AbortController };
vm.runInNewContext(file("app.js").toString(), context);
const {
  TEXT,
  language,
  validSnapshot,
  validCode,
  describe,
  names,
  accountTitle,
  hidesNames,
  logoOf,
  createClient,
} = context.ArgosPhone;

const NOW = 1_800_000_000_000;
const quota = (changes) => ({
  kind: "rolling",
  minutes: 300,
  left: 60,
  observedAt: NOW - 120_000,
  staleAfter: NOW + 600_000,
  resetAt: NOW + 3_600_000,
  approximate: false,
  partial: false,
  notStarted: false,
  source: "official",
  ...changes,
});
const snapshot = (changes) => ({
  generatedAt: NOW,
  paused: false,
  accounts: [{ provider: "Codex", number: 1, paused: false, failed: false, windows: [quota()] }],
  ...changes,
});
const texts = (said) => said.lines.map((line) => line.text).join("|");
const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness() {
  const calls = [];
  const states = [];
  const timers = new Map();
  let ids = 0;
  const h = { calls, states, timers, visible: true, time: 0 };
  h.client = createClient({
    fetch: (url, options) =>
      new Promise((resolve, reject) => {
        calls.push({
          url,
          options,
          answer: (status, body) => resolve({ status, json: async () => body }),
        });
        options.signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
    clock: () => h.time,
    setTimer: (run, delay) => {
      timers.set(++ids, { run, delay });
      return ids;
    },
    clearTimer: (id) => timers.delete(id),
    isVisible: () => h.visible,
    render: (state, busy) => {
      if (!busy) states.push(state);
    },
  });
  h.last = () => states.at(-1);
  h.delays = () => [...timers.values()].map((timer) => timer.delay);
  h.run = (delay) => {
    const [id, timer] = [...timers].find(([, value]) => value.delay === delay);
    timers.delete(id);
    timer.run();
  };
  h.read = async (status, body) => {
    void h.client.refresh();
    calls.at(-1).answer(status, body);
    await flush();
  };
  return h;
}

test("both languages have the same texts, and other languages get English", () => {
  assert.deepEqual(Object.keys(TEXT.es), Object.keys(TEXT.en));
  assert.equal(language("es-CO"), "es");
  assert.equal(language("fr"), "en");
  assert.equal(language(undefined), "en");
});

test("unknown is never shown as zero or full", () => {
  const unknown = describe(quota({ left: null }), NOW, "en");
  assert.equal(unknown.amount, "Unknown");
  assert.equal(unknown.level, "unknown");
  const empty = describe(quota({ left: 0 }), NOW, "en");
  assert.equal(empty.amount, "0%");
  assert.equal(empty.level, "exhausted");
  assert.equal(describe(quota({ left: 0.4 }), NOW, "en").amount, "<1%");
  assert.equal(describe(quota({ left: 25.9 }), NOW, "en").amount, "25%");
});

test("age, expiry and reset follow the clock of the PC", () => {
  const fresh = describe(quota(), NOW, "en");
  assert.equal(fresh.name, "5-hour limit");
  assert.equal(fresh.stale, false);
  assert.match(texts(fresh), /Resets in 1 hr\|Reading from 2 min ago\|Current for 10 min more/);
  assert.match(texts(fresh), /Source: official/);
  const old = describe(quota({ staleAfter: NOW, resetAt: NOW }), NOW, "en");
  assert.equal(old.stale, true);
  assert.match(texts(old), /Reset time passed/);
  assert.match(texts(old), /Out of date/);
  assert.match(texts(describe(quota({ resetAt: null }), NOW, "es")), /No se sabe/);
});

test("approximate is about the reset only", () => {
  const said = describe(quota({ approximate: true }), NOW, "en");
  assert.equal(said.amount, "60%");
  assert.match(texts(said), /Resets in about 1 hr/);
  assert.doesNotMatch(texts(describe(quota(), NOW, "en")), /about/);
});

test("a passed reset makes the amount unknown, whatever the PC sent", () => {
  for (const resetAt of [NOW, NOW - 1]) {
    const said = describe(quota({ resetAt, left: 60 }), NOW, "en");
    assert.equal(said.left, null);
    assert.equal(said.amount, "Unknown");
    assert.equal(said.level, "unknown");
  }
});

test("a reset that arrives on screen is drawn at once, also during a read", async () => {
  const h = harness();
  const data = snapshot();
  data.accounts[0].windows = [quota({ resetAt: NOW + 5_000 })];
  await h.read(200, data);
  assert.equal(describe(data.accounts[0].windows[0], h.last().pcNow, "en").left, 60);
  void h.client.refresh();
  h.time = 5_000;
  h.run(5_000);
  assert.equal(describe(data.accounts[0].windows[0], h.last().pcNow, "en").left, null);
  assert.equal(h.calls.length, 2);
  h.client.suspend();
  await flush();
  assert.equal(h.timers.size, 0);
});

test("no reading is called current after its reset or without an amount", () => {
  for (const changes of [{ resetAt: NOW }, { left: null }]) {
    assert.doesNotMatch(texts(describe(quota(changes), NOW, "en")), /Current for/);
    assert.doesNotMatch(texts(describe(quota(changes), NOW, "es")), /Vigente/);
    const old = describe(quota({ ...changes, staleAfter: NOW - 60_000 }), NOW, "en");
    assert.match(texts(old), /Out of date/);
  }
});

test("a reading from beyond the clock tolerance of the core is not recent or current", () => {
  const observedAt = NOW + 300_001;
  for (const [locale, warning] of [
    ["en", /clock/],
    ["es", /reloj/],
  ]) {
    const said = describe(quota({ observedAt }), NOW, locale);
    assert.match(texts(said), warning);
    assert.doesNotMatch(texts(said), /Current for|Vigente|less than a minute|menos de un minuto/);
    assert.equal(said.stale, true);
  }
  const old = describe(quota({ observedAt, staleAfter: NOW - 60_000 }), NOW, "en");
  assert.match(texts(old), /clock.*Out of date/);
  const within = describe(quota({ observedAt: NOW + 300_000 }), NOW, "en");
  assert.match(texts(within), /Current for/);
  assert.doesNotMatch(texts(within), /clock/);
});

test("partial limits are numbered, so that two never look the same", () => {
  const windows = [
    quota({ kind: "weekly", minutes: null }),
    quota({ kind: "weekly", minutes: null, partial: true }),
    quota({ kind: "weekly", minutes: null, partial: true }),
    quota({ partial: true }),
  ];
  assert.deepEqual(
    [...names(windows, "es")],
    [
      "Límite semanal",
      "Límite semanal · Algunos modelos 1",
      "Límite semanal · Algunos modelos 2",
      "Límite de 5 horas · Algunos modelos 1",
    ],
  );
  assert.equal(names(windows, "en")[1], "Weekly limit · Some models 1");
  assert.match(TEXT.es.hiddenNames, /nombres/);
});

test("a limit that has not started says so instead of an unknown reset", () => {
  const said = texts(describe(quota({ resetAt: null, notStarted: true }), NOW, "es"));
  assert.match(said, /Todavía no ha empezado/);
  assert.doesNotMatch(said, /No se sabe/);
});

test("a phone that is already linked is told how to unlink", async () => {
  const h = harness();
  void h.client.pair();
  h.calls[0].answer(423);
  await flush();
  assert.equal(h.last().view, "unlinked");
  assert.equal(h.last().notice, "alreadyLinked");
  await h.read(401);
  assert.equal(h.last().notice, "alreadyLinked");
  assert.match(TEXT.es.alreadyLinked, /Ajustes → Teléfono.*Desvincular/);
  assert.match(TEXT.en.alreadyLinked, /Unlink/);
  assert.match(TEXT.es.expired, /caducó o fue rechazada/);
  assert.match(TEXT.en.expired, /expired or was rejected/);
});

const isolated = (text) => `\u2068${text}\u2069`;

test("a shared account name is shown with its provider, and the fallback returns", () => {
  const account = { provider: "Claude", number: 2 };
  const shared = accountTitle({ ...account, alias: "<b>Work</b>" }, "en");
  assert.equal(shared.title, isolated("<b>Work</b>"));
  assert.equal(shared.subtitle, "Claude 2");
  for (const alias of [undefined, null, "", "  ", "\u202E\u2069"]) {
    const plain = accountTitle({ ...account, alias }, "es");
    assert.equal(plain.title, "Claude 2");
    assert.equal(plain.subtitle, null);
  }
});

test("shared text cannot leave its bidi isolation", () => {
  const { title } = accountTitle({ provider: "x", number: 1, alias: "a\u2069\u202Eb" }, "en");
  assert.equal(title, isolated("ab"));
});

test("shared model groups name the limits, and repeated names are numbered", () => {
  const weekly = (changes) => quota({ kind: "weekly", minutes: null, ...changes });
  const windows = [
    weekly({ modelGroup: "Opus", partial: true }),
    weekly({ partial: true }),
    weekly({ modelGroup: "Opus", partial: true }),
    weekly({ modelGroup: "Sonnet" }),
    quota(),
    quota(),
  ];
  assert.deepEqual(
    [...names(windows, "en")],
    [
      `Weekly limit · ${isolated("Opus")} (1)`,
      "Weekly limit · Some models 1",
      `Weekly limit · ${isolated("Opus")} (2)`,
      `Weekly limit · ${isolated("Sonnet")}`,
      "5-hour limit (1)",
      "5-hour limit (2)",
    ],
  );
});

test("the hidden-names notice is only for a partial limit without a shared group", () => {
  assert.equal(hidesNames([quota({ partial: true, modelGroup: "Opus" }), quota()]), false);
  assert.equal(hidesNames([quota({ partial: true })]), true);
  assert.equal(hidesNames([quota({ partial: true, modelGroup: " " })]), true);
});

test("shared names are optional text, and withdrawing them replaces the data", async () => {
  const shared = snapshot();
  shared.accounts[0].alias = "Work";
  shared.accounts[0].windows = [quota({ modelGroup: "Opus" })];
  assert.equal(validSnapshot(shared), true);
  for (const bad of [1, {}, true]) {
    const alias = snapshot();
    alias.accounts[0].alias = bad;
    assert.equal(validSnapshot(alias), false);
    const group = snapshot();
    group.accounts[0].windows = [quota({ modelGroup: bad })];
    assert.equal(validSnapshot(group), false);
  }
  const h = harness();
  await h.read(200, shared);
  assert.equal(h.last().data.accounts[0].alias, "Work");
  await h.read(200, snapshot());
  assert.equal(h.last().data.accounts[0].alias, undefined);
});

test("linking explains the address in both languages", () => {
  for (const locale of ["en", "es"]) assert.match(TEXT[locale].address, /https:\/\/.*:8444\//);
});

test("each provider has its logo, and the others have none", () => {
  const logos = {
    Claude: "claude",
    Codex: "codex",
    "GitHub Copilot": "copilot",
    Gemini: "gemini",
    Antigravity: "antigravity",
    "OpenCode Go": "opencode",
  };
  for (const [provider, file] of Object.entries(logos))
    assert.equal(logoOf(provider).src, `./logos/${file}.svg`);
  for (const provider of ["Codex", "GitHub Copilot", "OpenCode Go"])
    assert.equal(logoOf(provider).mono, true);
  for (const provider of ["Claude", "Gemini", "Antigravity"])
    assert.equal(logoOf(provider).mono, false);
  for (const provider of ["Other", "Manual", "constructor", "../x"])
    assert.equal(logoOf(provider), null);
});

test("unexpected data is rejected", () => {
  assert.equal(validSnapshot(snapshot()), true);
  assert.equal(validSnapshot(snapshot({ accounts: "no" })), false);
  assert.equal(validSnapshot(null), false);
  for (const change of [
    { left: undefined },
    { left: 101 },
    { source: "x" },
    { observedAt: "1" },
    { partial: undefined },
    { notStarted: 1 },
  ]) {
    const data = snapshot();
    data.accounts[0].windows = [quota(change)];
    assert.equal(validSnapshot(data), false, JSON.stringify(change));
  }
  assert.equal(validCode({ code: "01234567" }), true);
  for (const code of ["", "1234567", "123456789", "1234567a", " 12345678", 12345678])
    assert.equal(validCode({ code }), false, String(code));
});

test("reads without overlap, refreshes after 30 s and counts transit time", async () => {
  const h = harness();
  void h.client.refresh();
  void h.client.refresh();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.method, "GET");
  assert.equal(h.calls[0].options.cache, "no-store");
  h.time = 500;
  h.calls[0].answer(200, snapshot());
  await flush();
  assert.equal(h.last().view, "ready");
  assert.equal(h.last().pcNow, NOW + 500);
  assert.deepEqual(h.delays(), [30_000]);
});

test("the background clears data and a late answer is ignored", async () => {
  const h = harness();
  await h.read(200, snapshot());
  void h.client.refresh();
  h.visible = false;
  h.client.suspend();
  h.calls.at(-1).answer(200, snapshot());
  await flush();
  assert.equal(h.last().view, "loading");
  assert.equal(h.last().data, undefined);
  assert.equal(h.timers.size, 0);
  void h.client.refresh();
  assert.equal(h.calls.length, 2, "no requests while hidden");
});

test("errors, bad answers, timeouts and going offline clear data", async () => {
  for (const status of [500, 200]) {
    const h = harness();
    await h.read(200, snapshot());
    await h.read(status, { nope: true });
    assert.equal(h.last().view, "error");
    assert.equal(h.last().data, undefined);
  }
  const h = harness();
  void h.client.refresh();
  h.run(10_000);
  await flush();
  assert.equal(h.last().view, "error");
  await h.read(200, snapshot());
  h.client.offline();
  assert.equal(h.last().offline, true);
  assert.equal(h.last().data, undefined);
});

test("pairs only on request, waits every 3 s and then reads", async () => {
  const h = harness();
  await h.read(401);
  assert.equal(h.last().view, "unlinked");
  assert.equal(h.last().notice, null);
  assert.equal(h.calls.length, 1);
  void h.client.pair();
  void h.client.pair();
  void h.client.refresh();
  assert.equal(h.calls.length, 2);
  const post = h.calls[1];
  assert.equal(post.url, "./api/pair");
  assert.equal(post.options.method, "POST");
  assert.deepEqual({ ...post.options.headers }, { "X-Argos": "1" });
  assert.equal(post.options.credentials, "same-origin");
  assert.equal(post.options.body, undefined);
  post.answer(200, { code: "12345678" });
  await flush();
  assert.equal(h.last().code, "12345678");
  assert.deepEqual(h.delays(), [3_000]);
  h.run(3_000);
  h.calls.at(-1).answer(202, { code: "12345678" });
  await flush();
  assert.equal(h.last().view, "waiting");
  h.run(3_000);
  h.calls.at(-1).answer(200, snapshot());
  await flush();
  assert.equal(h.last().view, "ready");
});

test("expired, revoked, busy and restricted are told apart", async () => {
  const h = harness();
  await h.read(202, { code: "12345678" });
  await h.read(401);
  assert.equal(h.last().notice, "expired");
  await h.read(401);
  assert.equal(h.last().notice, "expired", "the notice stays until something else happens");
  await h.read(200, snapshot());
  await h.read(401);
  assert.equal(h.last().notice, "unlinked");
  void h.client.pair();
  h.calls.at(-1).answer(409);
  await flush();
  assert.equal(h.last().notice, "busy");
  await h.read(403);
  assert.equal(h.last().view, "forbidden");
});

test("a link made in the background is shown by the next read", async () => {
  const h = harness();
  void h.client.pair();
  h.visible = false;
  h.client.suspend();
  h.calls[0].answer(200, { code: "12345678" });
  await flush();
  assert.equal(h.last().view, "loading");
  h.visible = true;
  await h.read(401);
  assert.equal(h.last().notice, "expired");
});

test("the files respect the CSP and load nothing from outside", () => {
  const html = file("index.html").toString();
  const script = file("app.js").toString();
  assert.doesNotMatch(html, /\sstyle=|<style|\son\w+=|<script(?![^>]*\ssrc=)/i);
  assert.doesNotMatch(html, /https?:/i);
  assert.doesNotMatch(file("app.css").toString(), /url\(|@import/);
  assert.doesNotMatch(
    script,
    /innerHTML|outerHTML|insertAdjacentHTML|localStorage|sessionStorage|indexedDB|document\.cookie|serviceWorker|\beval\b|\.style\b/,
  );
});

test("the icons have the sizes that the manifest declares", () => {
  const manifest = JSON.parse(file("manifest.webmanifest").toString());
  for (const icon of manifest.icons) {
    const png = file(icon.src);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
});
