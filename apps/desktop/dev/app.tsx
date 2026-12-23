// The whole app with made-up data and without Rust. Only the development server serves this page:
// pnpm dev, then http://localhost:1420/dev/app.html?lang=es&theme=light&page=3 (or &popover). &new has one day of history and
// &tired has mostly used up accounts
import "../src/styles.css";

import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";

import { App } from "../src/App";
import type { AccountView } from "../src/generated/AccountView";
import type { AdviceView } from "../src/generated/AdviceView";
import type { AlertView } from "../src/generated/AlertView";
import type { HistoryView } from "../src/generated/HistoryView";
import type { LimitView } from "../src/generated/LimitView";
import type { PlanView } from "../src/generated/PlanView";
import { initI18n } from "../src/i18n";
import { Popover } from "../src/Popover";
import { SAMPLE } from "./sample";

const DAY = 86_400_000;
const now = Date.now();
const query = new URLSearchParams(location.search);
// &groups has Antigravity with one group of models, and Claude before its first value.
const all = SAMPLE(now).map((account): AccountView => {
  if (!query.has("groups")) return account;
  const summary = { ...account.summary, left: 100, window: "weekly", incomplete: false };
  if (account.provider === "google-antigravity")
    return {
      ...account,
      windows: account.windows.map((w) => ({ ...w, left: 100, notStarted: true })),
      summary,
      freshness: "fresh",
      observedAt: now - 840_000,
    };
  if (account.alias !== "After a reset") return account;
  return {
    ...account,
    windows: [],
    summary: { ...summary, left: null, window: null },
    freshness: "never",
    observedAt: null,
  };
});
// Mostly used up accounts, which is when the user needs an answer.
const tired = [0, 1, 4].flatMap((index) => {
  const account = all[index];
  const last = account?.windows.at(-1);
  if (account === undefined || last === undefined) return [];
  const windows = account.windows.map((w) => ({ ...w, left: w === last ? 0 : 100 }));
  const summary = {
    ...account.summary,
    left: 0,
    window: last.id,
    resetsAt: last.reset?.at ?? null,
  };
  return [{ ...account, windows, summary }];
});
const accounts = query.has("tired") ? [...tired, ...all.slice(5, 7)] : all;
const id = (index: number) => accounts[index]?.id ?? "";

const alert: AlertView = {
  account: id(1),
  kind: "exhausted",
  percent: null,
  limit: { kind: "rolling", minutes: 300 },
  group: null,
  at: now - 720_000,
};
const advice: AdviceView = {
  best: [
    { account: id(0), left: 41, resetsAt: now + 3 * DAY + 30_000 },
    { account: id(4), left: 64, resetsAt: now + 9 * DAY + 30_000 },
  ],
  reasons: ["preferred", "more_left"],
  skipped: [{ account: id(1), why: "exhausted" }],
  groups: ["Gemini Models"],
};
const limits: LimitView[] = accounts.slice(0, 5).flatMap(({ id: account, windows }, i) =>
  windows.map(({ id: window, name, group, left }) => ({
    account,
    window,
    name,
    group,
    peak: left === null ? null : 100 - left / 2,
    exhausted: i,
    projection:
      i === 1 ? { kind: "runs_out", from: now + DAY / 4, to: now + DAY / 2 } : { kind: "lasts" },
  })),
);
const history: HistoryView = {
  days: Array.from({ length: query.has("new") ? 1 : 24 }, (_, i) => ({
    day: new Date(now - i * DAY).toLocaleDateString("sv"),
    used: 45 + 40 * Math.sin(i * 1.7),
    exhausted: i % 9 === 4 ? 1 : 0,
  })),
  hours: Array.from({ length: 24 }, (_, h) =>
    query.has("new") ? Number(h === 20) : Math.max(0, 30 * Math.sin((h - 7) / 4.5)),
  ),
};
const plans: PlanView[] = accounts.map(({ id: account }, i) => ({
  account,
  subscription:
    i > 2
      ? null
      : {
          plan: i === 2 ? "Pro" : "Plus",
          kind: "paid",
          priceMinor: 2000,
          currency: "USD",
          billing: "monthly",
          renewsOn: "2026-12-28",
        },
  reserve: 10,
  priority: 2,
}));

const answers: Record<string, unknown> = {
  app_info: { version: "0.1.0", storage: "ready", backupAt: null },
  list_overview: {
    accounts: query.has("empty") ? [] : accounts,
    paused: false,
    alerts: query.has("alerts") ? [alert, { ...alert, at: alert.at - 60_000, percent: 75 }] : [],
  },
  recommend: query.has("tired")
    ? {
        best: [],
        reasons: [],
        skipped: [
          ...tired.map(({ id: account }) => ({ account, why: "exhausted" as const })),
          { account: id(4), why: "reserved" as const },
        ],
        groups: [],
      }
    : advice,
  list_limits: limits,
  limit_history: history,
  list_plans: plans,
  get_advisor: [{ task: "general", provider: "openai-codex" }],
  get_alert_settings: {
    notify: true,
    thresholds: [75, 90, 100],
    resets: true,
    problems: true,
    quiet: { from: 1320, to: 480 },
  },
  get_autostart: true,
  get_updates: { automatic: true, available: null, checkedAt: now - 3_600_000 },
  get_tool: { path: "C:/tools/official.exe", before: null },
  status_line_change: null,
  sync_accounts: query.has("offline") ? ["failed"] : ["updated"],
};

mockWindows("main");
mockIPC((command) => answers[command] ?? null, { shouldMockEvents: true });
await initI18n(query.get("lang") === "en" ? "en" : "es");
const theme = query.get("theme") === "light" ? "light" : "dark";
document.documentElement.style.colorScheme = theme;
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    query.has("popover") ? <Popover /> : <App initial={{ theme, language: "auto" }} />,
  );
const page = query.get("page");
if (page !== null)
  setTimeout(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: page, ctrlKey: true }));
    const press = query.get("press");
    if (press !== null)
      setTimeout(() => {
        [...document.querySelectorAll("button")]
          .find((b) => (b.getAttribute("aria-label") ?? b.textContent).includes(press))
          ?.click();
      }, 300);
  }, 300);
