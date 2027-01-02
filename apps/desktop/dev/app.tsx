// The whole app with made-up data and without Rust. Only the development server serves this page:
// pnpm dev, then http://localhost:1420/dev/app.html?lang=es&theme=light&page=3 (or &popover). &new has one day of history and
// &hours=12 or 24 has that clock and &tired has mostly used up accounts
import "../src/styles.css";

import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";

import { App } from "../src/App";
import type { AccountView } from "../src/generated/AccountView";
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
// Mostly used up accounts.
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
  id: "1",
  account: id(1),
  kind: "exhausted",
  percent: null,
  limit: { kind: "rolling", minutes: 300 },
  group: null,
  at: now - 720_000,
  read: false,
};
const limits: LimitView[] = accounts.slice(0, 5).flatMap(({ id: account, windows }, i) =>
  windows.map(({ id: window, name, group }) => ({
    account,
    window,
    name,
    group,
    projection:
      i === 1
        ? { kind: "runs_out", from: now + DAY / 4, to: now + DAY / 2 }
        : { kind: "lasts", left: i === 0 ? 38 : 4 },
  })),
);
const history: HistoryView = {
  days: Array.from({ length: query.has("new") ? 1 : 24 }, (_, i) => ({
    day: new Date(now - i * DAY).toLocaleDateString("sv"),
    used: i % 9 === 4 ? 100 : 45 + 40 * Math.sin(i * 1.7),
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
}));

const answers: Record<string, unknown> = {
  app_info: { version: "0.1.0", storage: "ready", backupAt: null },
  list_overview: {
    accounts: query.has("empty") ? [] : accounts,
    paused: false,
    alerts: query.has("alerts")
      ? [
          alert,
          { ...alert, id: "2", kind: "used", percent: 75, at: alert.at - 60_000 },
          { ...alert, id: "3", kind: "reset", account: id(0), at: alert.at - DAY, read: true },
        ]
      : [],
  },
  list_limits: limits,
  limit_history: history,
  list_plans: plans,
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
};

type DevPhone = {
  enabled: boolean;
  pending: string | null;
  connected: boolean;
  shareNames: boolean;
};
let phone: DevPhone = {
  enabled: query.has("phone") || query.has("pending") || query.has("connected"),
  pending: query.has("pending") ? "48291357" : null,
  connected: query.has("connected"),
  shareNames: query.has("names"),
};
const phoneCommand = (command: string, args: unknown): DevPhone | undefined => {
  if (command === "phone_status") return phone;
  if (command === "start_phone") {
    phone = { enabled: true, pending: null, connected: false, shareNames: false };
    return phone;
  }
  if (command === "stop_phone") {
    phone = { enabled: false, pending: null, connected: false, shareNames: false };
    return phone;
  }
  if (command === "decide_phone" && typeof args === "object" && args !== null) {
    const { code, approve, shareNames } = args as Record<string, unknown>;
    if (typeof code === "string" && code === phone.pending && typeof approve === "boolean") {
      phone = {
        enabled: true,
        pending: null,
        connected: approve,
        shareNames: approve && shareNames === true,
      };
    }
    return phone;
  }
  if (command === "unlink_phone") {
    phone = { ...phone, pending: null, connected: false, shareNames: false };
    return phone;
  }
  return undefined;
};

mockWindows("main");
// Each account takes a different time, as the real ones do.
const syncAccount = (account: string) =>
  new Promise((resolve) => {
    const end = () => {
      resolve(query.has("offline") ? "failed" : query.has("soon") ? "too_soon" : "updated");
    };
    setTimeout(end, 600 + 700 * accounts.findIndex((a) => a.id === account));
  });
mockIPC(
  (command, args) => {
    const phoneAnswer = phoneCommand(command, args);
    if (phoneAnswer !== undefined) return phoneAnswer;
    return command === "sync_account" && args !== undefined && "id" in args
      ? syncAccount(String(args.id))
      : (answers[command] ?? null);
  },
  { shouldMockEvents: true },
);
await initI18n(
  query.get("lang") === "en" ? "en" : "es",
  query.has("hours") ? query.get("hours") === "24" : null,
);
const theme = query.get("theme") === "light" ? "light" : "dark";
document.documentElement.style.colorScheme = theme;
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    query.has("popover") ? (
      <Popover />
    ) : (
      <App initial={{ theme, language: "auto", hours24: null }} />
    ),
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
