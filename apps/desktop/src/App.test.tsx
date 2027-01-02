import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SAMPLE } from "../dev/sample";
import { App } from "./App";
import type { AccountView } from "./generated/AccountView";
import type { AlertView } from "./generated/AlertView";
import type { AppInfo } from "./generated/AppInfo";
import type { Overview } from "./generated/Overview";
import type { Preferences } from "./generated/Preferences";
import { initI18n } from "./i18n";
import * as ipc from "./ipc";
import { Popover } from "./Popover";
import { toLocalInput } from "./time";

vi.mock("./ipc");

const initial: Preferences = { theme: "dark", language: "auto", hours24: null };
const info: AppInfo = { version: "1.2.3", storage: "ready", backupAt: null };
const all = () => SAMPLE(Date.now());
let accounts: AccountView[] = [];
let alerts: AlertView[] = [];
let changed = () => {
  // Set when the page starts to listen.
};
const refresh = () =>
  act(async () => {
    const calls = vi.mocked(ipc.listOverview).mock.calls.length;
    changed();
    await waitFor(() => {
      expect(ipc.listOverview).toHaveBeenCalledTimes(calls + 1);
    });
  });
const press = (key: string) => fireEvent.keyDown(window, { key, ctrlKey: true });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
/** The open account. */
const opened = () => document.getElementById("account-title")?.closest("section") ?? null;
const panel = () => {
  const section = opened();
  if (section === null) throw new Error("an open account expected");
  return within(section);
};
const title = () => panel().getByRole("heading", { level: 1 }).textContent;
/** Opens a part that is closed until it is asked for. */
const unfold = async (name: string) => {
  const heading = await panel().findByRole("heading", { name });
  const fold = heading.closest("details");
  if (fold === null) throw new Error("a part that opens expected");
  fold.open = true;
  return within(fold);
};
/** Goes to another view of the open account. */
const view = (name: string) => {
  fireEvent.click(panel().getByRole("tab", { name }));
  return within(panel().getByRole("tabpanel", { name }));
};
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Opens what a button opens. jsdom has no popovers, so this says what a browser would say. */
const pop = (opener: HTMLElement) => {
  const id = opener.getAttribute("popovertarget") ?? "";
  const box = document.getElementById(id);
  if (box === null) throw new Error("a picker expected");
  const toggle = (newState: string) => {
    box.style.display = newState === "open" ? "block" : "";
    fireEvent(box, Object.assign(new Event("toggle"), { newState }));
  };
  box.hidePopover = () => {
    toggle("closed");
  };
  toggle("open");
  return within(box);
};
const pick = (label: string | RegExp) => pop(screen.getByLabelText(label));
// jsdom has no layout or canvas. Run contrast and label-in-name in Chromium;
// axe uses pixels to tell icon ligatures apart from visible label text.
const expectAccessible = async () => {
  const { violations } = await axe.run(document.body, {
    rules: {
      "color-contrast": { enabled: false },
      "label-content-name-mismatch": { enabled: false },
      region: { enabled: false },
    },
  });
  expect(violations).toEqual([]);
};
const start = async () => {
  const view = render(<App initial={initial} />);
  await waitFor(() => {
    expect(screen.queryByText("Loading accounts…")).toBeNull();
  });
  return view;
};

beforeEach(async () => {
  // jsdom does not implement modal dialogs or scrolling.
  Element.prototype.scrollIntoView = () => undefined;
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  accounts = [];
  alerts = [];
  vi.mocked(ipc.isMaximized).mockResolvedValue(false);
  vi.mocked(ipc.onWindowResized).mockResolvedValue(() => undefined);
  vi.mocked(ipc.onSignInCode).mockResolvedValue(() => undefined);
  vi.mocked(ipc.getTool).mockResolvedValue({ path: "C:/tool.exe", before: null });
  vi.mocked(ipc.getAppInfo).mockResolvedValue(info);
  vi.mocked(ipc.takeAccount).mockResolvedValue(null);
  vi.mocked(ipc.onAccountAsked).mockResolvedValue(() => undefined);
  vi.mocked(ipc.listPlans).mockImplementation(() =>
    Promise.resolve(accounts.map(({ id }) => ({ account: id, subscription: null }))),
  );
  vi.mocked(ipc.listLimits).mockResolvedValue([]);
  vi.mocked(ipc.limitHistory).mockResolvedValue({ days: [], hours: [] });
  vi.mocked(ipc.getAutostart).mockResolvedValue(false);
  vi.mocked(ipc.getUpdates).mockResolvedValue({
    automatic: false,
    available: null,
    checkedAt: null,
  });
  vi.mocked(ipc.onUpdateChanged).mockResolvedValue(() => undefined);
  vi.mocked(ipc.phoneStatus).mockResolvedValue({
    enabled: false,
    pending: null,
    connected: false,
    shareNames: false,
  });
  vi.mocked(ipc.startPhone).mockResolvedValue({
    enabled: true,
    pending: null,
    connected: false,
    shareNames: false,
  });
  vi.mocked(ipc.stopPhone).mockResolvedValue({
    enabled: false,
    pending: null,
    connected: false,
    shareNames: false,
  });
  vi.mocked(ipc.decidePhone).mockResolvedValue({
    enabled: true,
    pending: null,
    connected: true,
    shareNames: false,
  });
  vi.mocked(ipc.unlinkPhone).mockResolvedValue({
    enabled: true,
    pending: null,
    connected: false,
    shareNames: false,
  });
  vi.mocked(ipc.getAlertSettings).mockResolvedValue({
    notify: true,
    thresholds: [50, 75, 90, 100],
    resets: true,
    problems: true,
    quiet: null,
  });
  vi.mocked(ipc.listOverview).mockImplementation(() =>
    Promise.resolve({ accounts, paused: false, alerts }),
  );
  vi.mocked(ipc.onOverviewChanged).mockImplementation((callback) => {
    changed = callback;
    return Promise.resolve(() => undefined);
  });
  await initI18n("en");
});
afterEach(cleanup);

describe("App", () => {
  it("shows the empty state in Spanish", async () => {
    await initI18n("es");
    render(<App initial={initial} />);
    expect(await screen.findByText("Aquí verás cuánto te queda")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows what is left without a click and recommends nothing", async () => {
    accounts = all();
    await start();
    const row = within(button("Personal").closest("li") ?? document.body);
    expect(row.getByText("41% left")).toBeDefined();
    expect(row.getByText("resets in 3 days")).toBeDefined();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Quotas");
    expect(screen.queryByRole("button", { name: "Why" })).toBeNull();
    expect(screen.queryByText(/recommend|^Use |next one back/i)).toBeNull();
    // The order never depends on what is left.
    const names = screen
      .getAllByRole("listitem")
      .map((item) => within(item).getByRole("button").textContent);
    expect(names.slice(0, 4)).toEqual(["After a reset", "Claude Pro", "Personal", "Study"]);
    await expectAccessible();
  });

  it("opens the account that the popover asked for", async () => {
    accounts = all();
    vi.mocked(ipc.takeAccount).mockResolvedValue("study");
    await start();
    expect(title()).toBe("Study");
    await waitFor(() => {
      expect(document.activeElement?.textContent).toBe("Study");
    });
  });

  it("groups a burst of changes into one read of the latest accounts", async () => {
    await start();
    vi.mocked(ipc.listOverview).mockClear();
    act(() => {
      for (const account of all()) {
        accounts = [account];
        changed();
      }
    });
    await screen.findByRole("button", { name: accounts[0]?.alias ?? "" });
    expect(ipc.listOverview).toHaveBeenCalledTimes(1);
  });

  it("reads the accounts again after a change and drops late answers", async () => {
    accounts = all().slice(0, 2);
    await start();
    let late: (value: Overview) => void = () => undefined;
    vi.mocked(ipc.listOverview).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve;
        }),
    );
    await refresh();
    accounts = all().slice(0, 1);
    act(changed);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Study" })).toBeNull();
    });
    expect(button("Personal")).toBeDefined();
    await act(() => {
      late({ accounts: [], paused: false, alerts: [] });
      return Promise.resolve();
    });
    expect(button("Personal")).toBeDefined();
  });

  it("focuses notifications and reports failed changes without losing the list", async () => {
    accounts = all().slice(0, 1);
    alerts = [
      {
        id: "seen-test",
        account: "personal",
        kind: "signedOut",
        percent: null,
        limit: null,
        group: null,
        read: false,
        at: Date.now(),
      },
    ];
    await start();
    const box = pop(button(/^Notifications/));
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Notifications" }));
    expect(box.getByText("just now")).toBeDefined();
    vi.mocked(ipc.readAlerts).mockRejectedValueOnce("storage");
    fireEvent.click(box.getByRole("button", { name: "Mark all as seen" }));
    expect(await box.findByText("Couldn't mark notifications as seen.")).toBeDefined();
    vi.mocked(ipc.dismissAlerts).mockRejectedValueOnce("storage");
    fireEvent.click(box.getByRole("button", { name: "Clear all" }));
    expect(await box.findByText("Couldn't clear notifications.")).toBeDefined();
    expect(box.getAllByRole("listitem")).toHaveLength(1);
    expect(button(/^Notifications, 1 unseen/)).toBeDefined();
    // Opening the account closes the list before the write can fail.
    vi.mocked(ipc.readAlerts).mockRejectedValueOnce("storage");
    fireEvent.click(box.getByRole("button", { name: /Personal, unseen$/ }));
    expect(title()).toBe("Personal");
    expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();
    expect(await screen.findByText("Couldn't mark notifications as seen.")).toBeDefined();
    const retry = pop(button(/^Notifications/));
    vi.mocked(ipc.readAlerts).mockResolvedValueOnce(undefined);
    fireEvent.click(retry.getByRole("button", { name: "Mark all as seen" }));
    expect(screen.queryByText("Couldn't mark notifications as seen.")).toBeNull();
  });

  it("tells what happened until it is dismissed", async () => {
    accounts = all();
    const account = accounts[0]?.id ?? "";
    const alert = (more: Partial<AlertView>): AlertView => ({
      id: JSON.stringify(more),
      read: false,
      account,
      kind: "used",
      percent: 90,
      limit: { kind: "rolling", minutes: 300 },
      group: null,
      at: Date.now() - 120_000,
      ...more,
    });
    alerts = [
      alert({}),
      alert({ kind: "reset", percent: null, limit: { kind: "weekly" }, group: "Gemini" }),
      alert({ kind: "signedOut", percent: null, limit: null }),
      alert({ account: "deleted while it was read" }),
    ];
    await start();
    // The page stays quiet, and the bell has the number. The deleted account is not counted.
    expect(screen.queryByText(/5-hour limit/)).toBeNull();
    const bell = () => button(/^Notifications/);
    expect(bell().getAttribute("aria-label")).toBe("Notifications, 3 unseen");
    const box = pop(bell());
    expect(box.getByText("You have 10% or less left of the 5-hour limit")).toBeDefined();
    expect(box.getByText("The weekly limit (Gemini) has reset")).toBeDefined();
    expect(box.getByText("The session ended. Connect the account again")).toBeDefined();
    await expectAccessible();
    // Each one leads to its account.
    const [first] = box.getAllByRole("listitem");
    vi.mocked(ipc.readAlerts).mockResolvedValue(undefined);
    fireEvent.click(
      within(first ?? document.body).getByRole("button", { name: /Personal, unseen$/ }),
    );
    expect(title()).toBe("Personal");
    expect(ipc.readAlerts).toHaveBeenLastCalledWith("{}");
    expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();
    // What was seen stays in the list, and the bell does not count it.
    const again = pop(bell());
    const [see] = again.getAllByRole("button", { name: /^Mark as seen/ });
    fireEvent.click(see ?? document.body);
    expect(ipc.readAlerts).toHaveBeenCalledTimes(2);
    expect(title()).toBe("Personal");
    fireEvent.click(again.getByRole("button", { name: "Mark all as seen" }));
    expect(ipc.readAlerts).toHaveBeenLastCalledWith(null);
    alerts = alerts.map((a) => ({ ...a, read: true }));
    act(changed);
    await waitFor(() => {
      expect(bell().getAttribute("aria-label")).toBe("Notifications");
    });
    expect(again.getAllByRole("listitem")).toHaveLength(3);
    expect(again.queryByRole("button", { name: /seen/ })).toBeNull();
    await expectAccessible();
    vi.mocked(ipc.dismissAlerts).mockResolvedValue(undefined);
    fireEvent.click(pop(bell()).getByRole("button", { name: "Clear all" }));
    expect(ipc.dismissAlerts).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Notifications" }));
    alerts = [];
    act(changed);
    expect(await screen.findByText("No notifications")).toBeDefined();
    expect(bell().getAttribute("aria-label")).toBe("Notifications");
    await expectAccessible();
  });

  it("saves what the user wants to be told", async () => {
    await start();
    press("2");
    const check = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
    await screen.findByLabelText("Windows notifications");
    expect(screen.getByText("Version 1.2.3")).toBeDefined();
    vi.mocked(ipc.setAlertSettings).mockResolvedValue(undefined);
    // The page shows what is left, and the setting keeps what is used.
    fireEvent.click(check("25%"));
    await waitFor(() => {
      expect(check("25%").checked).toBe(false);
    });
    fireEvent.click(check("Quiet hours"));
    await screen.findByLabelText("To");
    const to = pick("To");
    for (const [list = "", value = ""] of [
      ["Hour", "7"],
      ["Minutes", "30"],
      ["AM/PM", "AM"],
    ])
      fireEvent.click(within(to.getByRole("radiogroup", { name: list })).getByLabelText(value));
    await expectAccessible();
    fireEvent.click(to.getByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(ipc.setAlertSettings).toHaveBeenLastCalledWith({
        notify: true,
        thresholds: [50, 90, 100],
        resets: true,
        problems: true,
        quiet: { from: 1320, to: 450 },
      });
    });
    await expectAccessible();

    vi.mocked(ipc.setAlertSettings).mockRejectedValueOnce("storage");
    await waitFor(() => {
      expect(check("50%").disabled).toBe(false);
    });
    fireEvent.click(check("50%"));
    await screen.findByText(/couldn't/i);
    expect(check("50%").checked).toBe(true);
  });

  it("changes page with the mouse and with the keyboard", async () => {
    await start();
    const current = () => document.querySelector("[aria-current=page]")?.textContent;
    fireEvent.click(button(/Settings/));
    expect(current()).toMatch(/Settings/);
    press("1");
    expect(current()).toMatch(/Quotas/);
    expect(document.activeElement?.tagName).toBe("H1");
    fireEvent.keyDown(window, { key: "2" });
    press("3");
    expect(current()).toMatch(/Quotas/);
  });

  it("follows the shortcuts from the search that lists them", async () => {
    await start();
    const current = () => document.querySelector("[aria-current=page]")?.textContent;
    press("k");
    press("2");
    expect(current()).toMatch(/Settings/);
    expect(screen.queryByRole("dialog")).toBeNull();
    press("k");
    press("k");
    expect(screen.queryByRole("dialog")).toBeNull();
    press("k");
    press("n");
    expect(screen.getByRole("heading", { name: "Add account" })).toBeDefined();
    // Another dialog keeps what the user does there.
    press("1");
    expect(current()).toMatch(/Settings/);
  });

  it("changes the clock of every time", async () => {
    vi.mocked(ipc.setAlertSettings).mockResolvedValue(undefined);
    await start();
    press("2");
    const clock = await screen.findByLabelText<HTMLInputElement>("24-hour clock");
    expect(clock.checked).toBe(false);
    fireEvent.click(await screen.findByLabelText("Quiet hours"));
    await screen.findByLabelText("From");
    const from = () => screen.getByLabelText("From").textContent;
    expect(from()).toMatch(/^10:00\sPM$/);
    vi.mocked(ipc.setPreferences).mockResolvedValue({
      preferences: { ...initial, hours24: true },
      locale: "en",
    });
    fireEvent.click(clock);
    await waitFor(() => {
      expect(from()).toBe("22:00");
    });
    expect(ipc.setPreferences).toHaveBeenCalledWith({ ...initial, hours24: true });
    expect(clock.checked).toBe(true);
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("heading", { name: "Settings" })).toBeDefined();
    const hours = pick("From").getByRole("radiogroup", { name: "Hour" });
    expect(within(hours).getAllByRole("radio")).toHaveLength(24);
  });

  it("syncs with the keyboard and says how it ended", async () => {
    accounts = all();
    vi.mocked(ipc.syncAccount).mockImplementation((id) =>
      Promise.resolve(id === "personal" ? "failed" : "updated"),
    );
    await start();
    // The browser would reload the page.
    expect(press("r")).toBe(false);
    press("r");
    expect(await screen.findByText("Some accounts couldn't update")).toBeDefined();
    // Each account on its own, and only once.
    const own = accounts.filter(({ manual, paused }) => !manual && !paused).map(({ id }) => [id]);
    expect(vi.mocked(ipc.syncAccount).mock.calls).toEqual(own);
  });

  it("says how a sync ended for a moment, because the rows keep the problems", async () => {
    accounts = all();
    accounts = accounts.slice(0, 1);
    vi.mocked(ipc.syncAccount).mockResolvedValueOnce("updated").mockResolvedValueOnce("failed");
    await start();
    vi.useFakeTimers();
    const sync = () =>
      act(async () => {
        press("r");
        await vi.advanceTimersByTimeAsync(1_000);
      });
    const later = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(7_000);
      });
    try {
      await sync();
      expect(screen.getByText("Account updated")).toBeDefined();
      await later();
      expect(screen.queryByText("Account updated")).toBeNull();
      await sync();
      expect(screen.getByText("Couldn't update this account")).toBeDefined();
      await later();
      expect(screen.queryByText("Couldn't update this account")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says that the data is recent instead of asking to wait", async () => {
    accounts = all();
    accounts = accounts.slice(0, 2);
    vi.mocked(ipc.syncAccount).mockResolvedValue("too_soon");
    await start();
    vi.useFakeTimers();
    try {
      await act(async () => {
        press("r");
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(screen.getByText("You already have the latest data")).toBeDefined();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7_000);
      });
      expect(screen.queryByText("You already have the latest data")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows each account that is still syncing, and never calls a failed one recent", async () => {
    accounts = all()
      .slice(0, 2)
      .map((account, i) => ({ ...account, error: i === 0 ? "offline" : null }));
    const ends: ((result: "too_soon") => void)[] = [];
    vi.mocked(ipc.syncAccount).mockImplementation(
      () =>
        new Promise((resolve) => {
          ends.push(resolve);
        }),
    );
    await start();
    press("r");
    expect(screen.getByText("Updating, 0 of 2 done")).toBeDefined();
    const spinning = () => document.querySelectorAll("li .motion-safe\\:animate-spin").length;
    expect(spinning()).toBe(2);
    act(() => ends[1]?.("too_soon"));
    expect(await screen.findByText("Updating, 1 of 2 done")).toBeDefined();
    expect(spinning()).toBe(1);
    act(() => ends[0]?.("too_soon"));
    expect(await screen.findByText(/We just tried/)).toBeDefined();
    expect(spinning()).toBe(0);
  });

  it("keeps independent syncs in progress and reports a skipped account", async () => {
    accounts = all().slice(0, 2);
    const ends: ((result: "updated" | "skipped") => void)[] = [];
    vi.mocked(ipc.syncAccount).mockImplementation(
      () =>
        new Promise((resolve) => {
          ends.push(resolve);
        }),
    );
    await start();
    for (const name of ["Personal", "Study"]) {
      fireEvent.click(button(name));
      fireEvent.click(button("Sync"));
      fireEvent.click(button("Sync"));
    }
    press("r");
    expect(vi.mocked(ipc.syncAccount).mock.calls).toEqual([["personal"], ["study"]]);
    expect(screen.getByText("Updating, 0 of 2 done")).toBeDefined();
    act(() => ends[1]?.("skipped"));
    expect(await screen.findByText("Updating, 1 of 2 done")).toBeDefined();
    act(() => ends[0]?.("updated"));
    expect(await screen.findByText("Some accounts were skipped")).toBeDefined();
  });

  it("clears hidden filters when only one account remains", async () => {
    accounts = all().slice(0, 2);
    await start();
    type("Filter by amount left", "exhausted");
    expect(screen.queryByRole("button", { name: "Personal" })).toBeNull();
    accounts = accounts.slice(0, 1);
    await refresh();
    expect(button("Personal")).toBeDefined();
    accounts = all();
    await refresh();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("drops a filter option that no longer exists", async () => {
    accounts = all();
    await start();
    type("Filter by provider", "Claude");
    type("Filter by limit", "monthly");
    accounts = accounts.slice(0, 2);
    await refresh();
    expect(button("Study")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("keeps an unsaved name across a failed refresh and recovery", async () => {
    accounts = all();
    await start();
    fireEvent.click(button("Personal"));
    const field = view("Account").getByDisplayValue("Personal");
    fireEvent.change(field, { target: { value: "Pending edits" } });
    vi.mocked(ipc.listOverview).mockRejectedValueOnce("storage");
    await refresh();
    expect(screen.getByText(/Showing the last available data/)).toBeDefined();
    await refresh();
    expect(screen.queryByText(/Showing the last available data/)).toBeNull();
    expect(screen.getByDisplayValue("Pending edits")).toBe(field);
  });

  it("expires cached quota even when the next refresh fails", async () => {
    vi.useFakeTimers();
    try {
      accounts = all().slice(1, 2);
      await act(() => {
        render(<App initial={initial} />);
        return Promise.resolve();
      });
      expect(screen.getByText("Used up")).toBeDefined();
      vi.mocked(ipc.listOverview).mockRejectedValue("storage");
      // The next minute tick is after the five-hour limit's reset.
      vi.setSystemTime(Date.now() + 60 * 60_000);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(61_000);
      });
      expect(screen.getByText(/Showing the last available data/)).toBeDefined();
      expect(screen.getByText("Unknown")).toBeDefined();
      expect(screen.queryByText("Used up")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides forecasts for unknown limits in both views", async () => {
    accounts = all().filter(({ alias }) => alias === "Google");
    vi.mocked(ipc.listLimits).mockResolvedValue([
      {
        account: "google",
        window: "weekly",
        name: { kind: "weekly" },
        group: null,
        projection: { kind: "runs_out", from: Date.now() + 3600000, to: null },
      },
    ]);
    await start();
    await act(() => {
      fireEvent.click(button("Google"));
      return Promise.resolve();
    });
    expect(panel().queryByText(/At worst/)).toBeNull();
    const history = view("History");
    await history.findByRole("figure", { name: "Usage" });
    expect(history.queryByText("At this pace")).toBeNull();
  });

  it("reports a failed pause from search", async () => {
    accounts = all();
    vi.mocked(ipc.setMonitoringPaused).mockRejectedValueOnce("storage");
    await start();
    press("k");
    fireEvent.click(screen.getByRole("option", { name: /Pause automatic sync/ }));
    expect(await screen.findByText("Couldn't pause automatic sync.")).toBeDefined();
  });

  it("filters by limit, provider and what is left", async () => {
    accounts = all();
    await start();
    const names = () =>
      screen.queryAllByRole("listitem").map((item) => within(item).getByRole("button").textContent);
    const total = names().length;
    type("Filter by provider", "Codex");
    expect(names()).toEqual(["Personal", "Study"]);
    expect(screen.getByText(`2 of ${String(total)} accounts`)).toBeDefined();
    // The limit also decides what a row shows.
    const row = (name: string) => within(button(name).closest("li") ?? document.body);
    expect(row("Study").getByText("Used up")).toBeDefined();
    type("Filter by limit", "weekly");
    expect(row("Study").getByText("22% left")).toBeDefined();
    type("Filter by amount left", "low");
    expect(names()).toEqual(["Study"]);
    await expectAccessible();
    type("Filter by amount left", "exhausted");
    expect(names()).toEqual([]);
    expect(screen.getByText("No account matches these filters.")).toBeDefined();
    // They are still there after a look at the settings.
    press("2");
    press("1");
    expect(names()).toEqual([]);
    fireEvent.click(button("Clear filters"));
    expect(names()).toHaveLength(total);
  });

  it("names the group of models in the list only when an account has several", async () => {
    const google = all().filter(({ provider }) => provider === "google-antigravity");
    const windows = google[0]?.windows ?? [];
    accounts = google;
    const { unmount } = await start();
    expect(screen.queryByText("Gemini Models")).toBeNull();
    unmount();
    accounts = google.map((a) => ({
      ...a,
      windows: [
        ...windows,
        ...windows.map((w) => ({ ...w, id: "other", group: "Claude and GPT" })),
      ],
    }));
    await start();
    fireEvent.click(button(google[0]?.alias ?? ""));
    expect(panel().getByText(/Gemini Models/)).toBeDefined();
    expect(panel().getByText(/Claude and GPT/)).toBeDefined();
  });

  it("syncs only the open account", async () => {
    accounts = all();
    vi.mocked(ipc.syncAccount).mockResolvedValue("failed");
    await start();
    fireEvent.click(button("Personal"));
    fireEvent.click(button("Sync"));
    expect(await screen.findByText("Couldn't update this account")).toBeDefined();
    expect(ipc.syncAccount).toHaveBeenLastCalledWith("personal");
  });

  it("finds an account by name in the commands", async () => {
    accounts = all();
    await start();
    press("k");
    const input = within(screen.getByRole("dialog")).getByRole("combobox");
    fireEvent.change(input, { target: { value: "  STUDY" } });
    expect(within(screen.getByRole("dialog")).getAllByRole("option")).toHaveLength(1);
    await expectAccessible();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(title()).toBe("Study");
  });

  it("closes the commands with a click outside, not inside", async () => {
    await start();
    press("k");
    const dialog = screen.getByRole("dialog");
    fireEvent.pointerDown(within(dialog).getByRole("combobox"));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    fireEvent.pointerDown(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("has its own window buttons", async () => {
    let resized: () => void = () => undefined;
    vi.mocked(ipc.onWindowResized).mockImplementation((callback) => {
      resized = callback;
      return Promise.resolve(() => undefined);
    });
    for (const command of [ipc.minimizeWindow, ipc.toggleMaximized, ipc.closeWindow])
      vi.mocked(command).mockResolvedValue(undefined);
    await start();
    fireEvent.click(button("Minimize"));
    expect(ipc.minimizeWindow).toHaveBeenCalledOnce();
    fireEvent.click(button("Maximize"));
    expect(ipc.toggleMaximized).toHaveBeenCalledOnce();
    vi.mocked(ipc.isMaximized).mockResolvedValue(true);
    act(resized);
    expect(await screen.findByRole("button", { name: "Restore" })).toBeDefined();
    fireEvent.click(button("Close"));
    expect(ipc.closeWindow).toHaveBeenCalledOnce();
  });

  it("moves through the commands with the arrows", async () => {
    await start();
    press("k");
    const input = within(screen.getByRole("dialog")).getByRole("combobox");
    const expectSelected = (name: string) => screen.getByRole("option", { selected: true, name });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expectSelected("Pause automatic sync");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expectSelected("Go to Quotas");
    // The pointer moves the same mark, so that two rows are never marked.
    fireEvent.pointerMove(screen.getByRole("option", { name: "Go to Settings" }));
    expectSelected("Go to Settings");
  });

  it("finds an account by its provider and shows what is left", async () => {
    accounts = all();
    await start();
    press("k");
    const dialog = within(screen.getByRole("dialog"));
    expect(
      dialog.getAllByRole("group").map((group) => group.getAttribute("aria-labelledby")),
    ).toHaveLength(2);
    fireEvent.change(dialog.getByRole("combobox"), { target: { value: "personal codex" } });
    const found = dialog.getByRole("option");
    expect(found.textContent).toMatch(/Personal.*Codex.*41%/);
    await expectAccessible();
    fireEvent.click(found);
    expect(title()).toBe("Personal");
  });

  it("shows the phone settings when asked and shares only after a click", async () => {
    await start();
    expect(ipc.phoneStatus).not.toHaveBeenCalled();
    press("2");
    expect(await screen.findByRole("heading", { name: "Phone" })).toBeDefined();
    await waitFor(() => {
      expect(ipc.phoneStatus).toHaveBeenCalledOnce();
    });
    const toggle = screen.getByRole<HTMLInputElement>("checkbox", {
      name: "Share with my phone",
    });
    expect(toggle.checked).toBe(false);
    expect(ipc.startPhone).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(ipc.startPhone).toHaveBeenCalledOnce();
    });
    expect(await screen.findByText("Waiting for the phone to ask to link.")).toBeDefined();
    expect(screen.getByText("tailscale serve --https=8444 http://127.0.0.1:47821")).toBeDefined();
    await expectAccessible();
  });
});

describe("adding an account", () => {
  it("connects with a key that never reaches the page", async () => {
    vi.mocked(ipc.connectWithKey).mockRejectedValueOnce("key_rejected");
    vi.mocked(ipc.connectWithKey).mockResolvedValueOnce("personal");
    await start();
    press("n");
    fireEvent.click(button("OpenCode Go"));
    expect(document.activeElement).toBe(screen.getByLabelText("Account name"));
    type("Account name", "Personal");
    expect(document.querySelector("input[type=password]")).toBeNull();
    await expectAccessible();
    fireEvent.click(button("Enter key"));
    expect(await screen.findByText(/doesn't accept this key/)).toBeDefined();
    accounts = all();
    act(changed);
    fireEvent.click(button("Enter key"));
    await waitFor(() => {
      expect(title()).toBe("Personal");
    });
    expect(ipc.connectWithKey).toHaveBeenLastCalledWith("opencode-go", "Personal");
  });

  it("signs in to Codex with the browser, and can be cancelled", async () => {
    let fail: (cause: unknown) => void = () => undefined;
    vi.mocked(ipc.connectWithBrowser).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    vi.mocked(ipc.cancelSignIn).mockImplementation(() => {
      fail("cancelled");
      return Promise.resolve(undefined);
    });
    await start();
    press("n");
    fireEvent.click(button("Codex"));
    type("Account name", "Work");
    fireEvent.click(button("Connect"));
    expect(ipc.connectWithBrowser).toHaveBeenCalledWith("openai-codex", "Work");
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    await expectAccessible();
    expect(button("Choose another provider").disabled).toBe(true);
    fireEvent.click(button("Cancel"));
    expect(await screen.findByText(/You cancelled/)).toBeDefined();
    expect(button("Connect")).toBeDefined();
    // The error belongs to that provider.
    fireEvent.click(button("Choose another provider"));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Add account" }));
    fireEvent.click(button("GitHub Copilot"));
    expect(screen.queryByText(/You cancelled/)).toBeNull();
    // Closing the dialog ends the sign-in too, because nobody would see it.
    vi.mocked(ipc.connectWithBrowser).mockReturnValueOnce(new Promise(() => undefined));
    fireEvent.click(button("Connect"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    expect(ipc.cancelSignIn).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the code that GitHub asks for", async () => {
    let show: Parameters<typeof ipc.onSignInCode>[0] = () => undefined;
    vi.mocked(ipc.onSignInCode).mockImplementation((callback) => {
      show = callback;
      return Promise.resolve(() => undefined);
    });
    vi.mocked(ipc.connectWithBrowser).mockReturnValueOnce(new Promise(() => undefined));
    await start();
    press("n");
    fireEvent.click(button("GitHub Copilot"));
    fireEvent.click(button("Connect"));
    act(() => {
      show({ page: "https://github.com/login/device", code: "AB12-CD34" });
    });
    expect(screen.getByText("AB12-CD34")).toBeDefined();
    await expectAccessible();
  });

  it("adds the account that Claude Code already has", async () => {
    vi.mocked(ipc.connectLocal).mockRejectedValueOnce("account_in_use");
    await start();
    press("n");
    fireEvent.click(button("Claude"));
    await expectAccessible();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }),
    );
    expect(await screen.findByText("You already added this Claude account.")).toBeDefined();
  });

  it("offers only what each connection can do", async () => {
    const [first] = all();
    accounts = ["anthropic-claude", "google-antigravity"].map((provider) => ({
      ...(first ?? expect.fail()),
      id: provider,
      alias: provider,
      provider,
      error: "auth_expired",
    }));
    await start();
    expect(screen.queryByRole("button", { name: /Sign in again|Replace key/ })).toBeNull();
    fireEvent.click(button("anthropic-claude"));
    expect(button("Sync")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Sign in again|Replace key/ })).toBeNull();
    expect(panel().getByText(/isn't signed in. Sign in there/)).toBeDefined();
  });

  it("keeps the selector usable while a different history loads or fails", async () => {
    accounts = all().slice(0, 1);
    vi.mocked(ipc.listLimits).mockResolvedValue(
      (accounts[0]?.windows ?? []).map(({ id, name }) => ({
        account: "personal",
        window: id,
        name,
        group: null,
        projection: { kind: "unknown" },
      })),
    );
    let fail = () => {
      /* Assigned by the pending request. */
    };
    vi.mocked(ipc.limitHistory)
      .mockResolvedValueOnce({
        days: [{ day: toLocalInput(Date.now()).slice(0, 10), used: 59, exhausted: 0 }],
        hours: [],
      })
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = () => {
              reject(new Error("storage"));
            };
          }),
      );
    await start();
    fireEvent.click(button("Personal"));
    const past = view("History");
    await past.findByRole("figure", { name: "Usage" });
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    type("Limit", "rolling");
    expect(past.queryByRole("figure")).toBeNull();
    expect(past.queryByText("Highest usage")).toBeNull();
    fail();
    expect(await past.findByText("The history couldn't be read.")).toBeDefined();
    type("Limit", "weekly");
    await past.findByRole("figure", { name: "Usage" });
    expect(past.getByRole<HTMLInputElement>("radio", { name: "Week" }).checked).toBe(true);
    expect(past.queryByText("Never")).toBeNull();
  });

  it("defers hidden chart reads and preserves the chosen period", async () => {
    accounts = all().slice(0, 1);
    vi.mocked(ipc.listLimits).mockImplementation(() =>
      Promise.resolve([
        {
          account: "personal",
          window: "weekly",
          group: null,
          name: { kind: "weekly" },
          projection: { kind: "unknown" },
        },
      ]),
    );
    await start();
    fireEvent.click(button("Personal"));
    await view("History").findByRole("figure", { name: "Usage" });
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    view("Limits");
    vi.mocked(ipc.limitHistory).mockClear();
    accounts = accounts.map((a) => ({ ...a, observedAt: Date.now() + 1000 }));
    await refresh();
    expect(ipc.limitHistory).not.toHaveBeenCalled();
    const history = view("History");
    const week = await history.findByRole<HTMLInputElement>("radio", { name: "Week" });
    expect(week.checked).toBe(true);
    expect(ipc.limitHistory).toHaveBeenCalledOnce();
    view("Limits");
    expect(view("History").getByRole("radio", { name: "Week" })).toBe(week);
    expect(ipc.limitHistory).toHaveBeenCalledOnce();
  });

  it("keeps the chart and the focus in place while a new reading loads", async () => {
    accounts = all().slice(0, 1);
    vi.mocked(ipc.listLimits).mockImplementation(() =>
      Promise.resolve([
        {
          account: "personal",
          window: "weekly",
          group: null,
          name: { kind: "weekly" },
          projection: { kind: "unknown" },
        },
      ]),
    );
    await start();
    fireEvent.click(button("Personal"));
    const past = view("History");
    await past.findByRole("figure", { name: "Usage" });
    const week = past.getByRole("radio", { name: "Week" });
    week.focus();
    let answer = () => {
      /* Assigned by the pending request. */
    };
    const reads = vi.mocked(ipc.limitHistory).mock.calls.length;
    vi.mocked(ipc.limitHistory).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => {
            resolve({ days: [], hours: [] });
          };
        }),
    );
    accounts = accounts.map((a) => ({ ...a, observedAt: Date.now() + 1000 }));
    await refresh();
    await waitFor(() => {
      expect(vi.mocked(ipc.limitHistory).mock.calls.length).toBe(reads + 1);
    });
    expect(past.getByRole("figure", { name: "Usage" })).toBeDefined();
    expect(document.activeElement).toBe(week);
    answer();
    await waitFor(() => {
      expect(past.queryByText("Never")).toBeNull();
    });
    expect(document.activeElement).toBe(week);
  });

  it("discards an old forecast when a new reading arrives", async () => {
    accounts = all().slice(0, 1);
    vi.mocked(ipc.listLimits)
      .mockResolvedValueOnce([
        {
          account: "personal",
          window: "weekly",
          group: null,
          name: { kind: "weekly" },
          projection: { kind: "runs_out", from: Date.now() + 3_600_000, to: null },
        },
      ])
      .mockImplementationOnce(() => new Promise(() => undefined));
    await start();
    fireEvent.click(button("Personal"));
    await panel().findByText(/At worst/);
    accounts = accounts.map((a) => ({
      ...a,
      observedAt: Date.now(),
      windows: a.windows.map((q) => ({ ...q, left: 95 })),
    }));
    await refresh();
    expect(panel().queryByText(/At worst/)).toBeNull();
  });

  it("drops elapsed predictions even before the next background read", async () => {
    accounts = all().slice(0, 1);
    vi.mocked(ipc.listLimits).mockResolvedValue([
      {
        account: "personal",
        window: "weekly",
        group: null,
        name: { kind: "weekly" },
        projection: { kind: "runs_out", from: Date.now() - 90_000, to: Date.now() - 60_000 },
      },
    ]);
    await start();
    fireEvent.click(button("Personal"));
    const past = view("History");
    await past.findByRole("figure", { name: "Usage" });
    expect(past.queryByText("At this pace")).toBeNull();
  });

  it("shows the history of the open account", async () => {
    accounts = all().slice(0, 2);
    const [first] = accounts;
    const local = new Date();
    const today = [local.getFullYear(), local.getMonth() + 1, local.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
    const limit = { account: first?.id ?? "", group: null };
    const from = Date.now() + 60 * 60_000;
    vi.mocked(ipc.listLimits).mockResolvedValue([
      {
        ...limit,
        window: "rolling",
        name: { kind: "rolling", minutes: 300 },
        projection: { kind: "unknown" },
      },
      {
        ...limit,
        window: "weekly",
        name: { kind: "weekly" },
        projection: { kind: "runs_out", from, to: null },
      },
    ]);
    const older = new Date(local);
    older.setDate(older.getDate() - 40);
    vi.mocked(ipc.limitHistory)
      .mockResolvedValueOnce({
        days: [
          { day: toLocalInput(older.getTime()).slice(0, 10), used: 100, exhausted: 1 },
          { day: today, used: 59, exhausted: 2 },
        ],
        hours: Array.from({ length: 24 }, (_, hour) => (hour === 9 ? 30 : hour === 10 ? 10 : 0)),
      })
      .mockResolvedValueOnce({
        days: [{ day: today, used: 20, exhausted: 0 }],
        hours: [],
      });
    await start();
    fireEvent.click(button("Personal"));
    // Only the limit that may not last has a warning.
    expect(await panel().findAllByText(/At worst, it would run out/)).toHaveLength(1);
    const past = view("History");
    const chart = await past.findByRole("figure", { name: "Usage" });
    // It starts with the limit that stops the account first.
    expect(ipc.limitHistory).toHaveBeenLastCalledWith("personal", "weekly");
    expect(ipc.listLimits).toHaveBeenLastCalledWith("personal");
    const fact = (name: string) => past.getByText(name).parentElement?.textContent;
    expect(fact("Highest usage")).toMatch(/59%today$/);
    expect(fact("Used up")).toMatch(/2 times.*30 days/);
    expect(fact("Peak hour")).toMatch(/9 AM75% of usage/);
    expect(past.getByText(/At worst, it would run out/)).toBeDefined();
    const table = within(chart).getByRole("table", { hidden: true });
    const rows = within(table).getAllByRole("row", { hidden: true });
    // The heading and a week, although only today has a value.
    expect(rows).toHaveLength(8);
    expect(rows.at(-1)?.textContent).toContain("59%, used up 2 times");
    expect(rows.at(-2)?.textContent).toContain("no data");
    expect(chart.querySelectorAll(".no-data")).toHaveLength(1);
    fireEvent.pointerEnter(chart.querySelector("[data-column]") ?? document.body);
    expect(chart.querySelector("[data-readout]")?.textContent).toContain("no data");
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    expect(fact("Used up")).toMatch(/3 times.*12 months/);
    expect(within(chart).getByRole("columnheader", { name: "Month", hidden: true })).toBeDefined();
    expect(past.getByRole("figure", { name: "When you use it" })).toBeDefined();
    await expectAccessible();

    type("Limit", "rolling");
    await waitFor(() => {
      expect(ipc.limitHistory).toHaveBeenLastCalledWith("personal", "rolling");
    });
    expect(fact("Used up")).toMatch(/Never/);
    expect(past.queryByText("At this pace")).toBeNull();
  });

  it("never shows the history of another account", async () => {
    accounts = all().slice(0, 2);
    vi.mocked(ipc.listLimits).mockResolvedValue([
      {
        account: "personal",
        window: "weekly",
        name: { kind: "weekly" },
        group: null,
        projection: { kind: "lasts", left: 38 },
      },
    ]);
    await start();
    fireEvent.click(button("Study"));
    expect(await view("History").findByText("No history yet.")).toBeDefined();
    expect(ipc.limitHistory).not.toHaveBeenCalled();
    expect(screen.queryByRole("figure")).toBeNull();
    vi.mocked(ipc.listLimits).mockRejectedValue("storage");
    fireEvent.click(button("Personal"));
    expect(await view("History").findByText("The history couldn't be read.")).toBeDefined();
  });

  it("moves through the views of an account with the arrows and keeps what was typed", async () => {
    accounts = all();
    await start();
    fireEvent.click(button("Study"));
    const tab = (name: string) => panel().getByRole("tab", { name });
    fireEvent.keyDown(tab("Limits"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tab("Account"));
    expect(tab("Account").getAttribute("aria-selected")).toBe("true");
    type("Account name", "Half a na");
    fireEvent.keyDown(tab("Account"), { key: "Home" });
    expect(document.activeElement).toBe(tab("Limits"));
    // The other views are out of sight, but not forgotten.
    expect(panel().getAllByRole("tabpanel")).toHaveLength(1);
    view("Account");
    expect(screen.getByLabelText<HTMLInputElement>("Account name").value).toBe("Half a na");
    await expectAccessible();
  });

  it("closes the account with Esc and goes back to its row", async () => {
    accounts = all();
    await start();
    fireEvent.click(button("Study"));
    expect(document.activeElement?.textContent).toBe("Study");
    expect(document.activeElement?.tagName).toBe("H1");
    // Another row opens at once, without closing the first.
    fireEvent.click(button("Personal"));
    expect(title()).toBe("Personal");
    const name = view("Account").getByLabelText("Account name");
    fireEvent.keyDown(name, { key: "Escape" });
    expect(title()).toBe("Personal");
    press("k");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(opened()).not.toBeNull();
    screen.getByRole<HTMLDialogElement>("dialog").close();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(opened()).toBeNull();
    expect(document.activeElement).toBe(button("Personal"));
    fireEvent.click(button("Personal"));
    fireEvent.click(button("Close account"));
    expect(document.activeElement).toBe(button("Personal"));
  });

  it("exports the history and adds up what the plans cost", async () => {
    accounts = all().slice(0, 2);
    vi.mocked(ipc.listPlans).mockResolvedValue([
      {
        account: "personal",
        subscription: {
          plan: "Plus",
          kind: "student",
          priceMinor: 1999,
          currency: "USD",
          billing: "monthly",
          renewsOn: null,
        },
      },
      { account: "study", subscription: null },
    ]);
    vi.mocked(ipc.exportHistory).mockResolvedValue("C:/Downloads/argos.csv");
    await start();
    press("2");
    expect(await screen.findByText("$19.99 a month, $239.88 a year")).toBeDefined();
    fireEvent.click(button("CSV"));
    expect(await screen.findByText("Saved in C:/Downloads/argos.csv")).toBeDefined();
    expect(ipc.exportHistory).toHaveBeenCalledWith("csv");
    await expectAccessible();
  });

  it("keeps the plan of an account", async () => {
    accounts = all().slice(0, 1);
    const [first] = accounts;
    const id = first?.id ?? "";
    vi.mocked(ipc.setSubscription).mockResolvedValue(undefined);
    await start();
    fireEvent.click(button(first?.alias ?? ""));
    view("Account");
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Name of the plan"));
    type("Name of the plan", "Plus");
    type("Price", "19.999");
    const save = () =>
      within(screen.getByRole("group", { name: "Subscription" })).getByRole("button", {
        name: "Save",
      });
    fireEvent.click(save());
    expect(await screen.findByText(/Type a price such as/)).toBeDefined();
    expect(ipc.setSubscription).not.toHaveBeenCalled();
    type("Price", "19.99");
    type("Currency (three letters)", "eur");
    const renewal = pick("Renewal date");
    fireEvent.click(renewal.getByRole("button", { current: "date" }));
    const today = toLocalInput(Date.now()).slice(0, 10);
    await expectAccessible();
    fireEvent.click(save());
    await waitFor(() => {
      expect(ipc.setSubscription).toHaveBeenCalledWith(id, {
        plan: "Plus",
        kind: "paid",
        priceMinor: 1999,
        currency: "EUR",
        billing: "monthly",
        renewsOn: today,
      });
    });
    expect(await screen.findByText(/^Plus, \u20ac19.99 a month, renews on /)).toBeDefined();
    fireEvent.click(button("Edit"));
    fireEvent.click(button("Remove this data"));
    await waitFor(() => {
      expect(ipc.setSubscription).toHaveBeenLastCalledWith(id, null);
    });
    expect(screen.queryByText(/recommend|reserve|priority/i)).toBeNull();
  });

  it("starts a page at its top and has no settings to recommend", async () => {
    await start();
    const main = screen.getByRole("heading", { level: 1 }).closest("main > div");
    if (main === null) throw new Error("the list expected");
    main.scrollTop = 300;
    press("2");
    await screen.findByLabelText("Windows notifications");
    // A page starts at its top, with the focus on its title.
    expect(main.scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByText(/recommend/i)).toBeNull();
  });

  it("says when the program of a provider changed", async () => {
    const [first] = all();
    const account = (provider: string) => ({
      ...(first ?? expect.fail()),
      id: provider,
      alias: provider,
      provider,
    });
    accounts = [account("openai-codex")];
    vi.mocked(ipc.getTool).mockResolvedValue({ path: "C:/b.exe", before: "C:/a.exe" });
    vi.mocked(ipc.acceptTool).mockResolvedValue(undefined);
    await start();
    fireEvent.click(button("openai-codex"));
    expect(await screen.findByText(/a different program: C:\/a.exe/)).toBeDefined();
    await expectAccessible();
    fireEvent.click(button("That's fine, I knew"));
    await waitFor(() => {
      expect(screen.queryByText(/a different program/)).toBeNull();
    });
    expect(view("Account").getByText("Program: C:/b.exe")).toBeDefined();
  });

  it("asks once about the daily check, and only with accounts", async () => {
    const undecided = { automatic: null, available: null, checkedAt: null };
    vi.mocked(ipc.getUpdates).mockResolvedValue(undecided);
    vi.mocked(ipc.setAutomaticUpdates).mockResolvedValue(undefined);
    const { unmount } = await start();
    expect(screen.queryByText("Want Argos to check for new versions every day?")).toBeNull();
    unmount();
    accounts = all();
    await start();
    expect(
      await screen.findByText("Want Argos to check for new versions every day?"),
    ).toBeDefined();
    await expectAccessible();
    fireEvent.click(button("No"));
    await waitFor(() => {
      expect(screen.queryByText("Want Argos to check for new versions every day?")).toBeNull();
    });
    expect(ipc.setAutomaticUpdates).toHaveBeenCalledExactlyOnceWith(false);
    expect(ipc.checkUpdates).not.toHaveBeenCalled();
  });

  it("finds a new version and installs it only after a click", async () => {
    const found = { automatic: false, available: "0.2.0", checkedAt: Date.now() };
    vi.mocked(ipc.checkUpdates).mockRejectedValueOnce("offline").mockResolvedValueOnce(found);
    vi.mocked(ipc.installUpdate).mockRejectedValue("update_refused");
    await start();
    press("2");
    fireEvent.click(await screen.findByRole("button", { name: "Check now" }));
    expect(await screen.findByText(/no connection/)).toBeDefined();
    fireEvent.click(button("Check now"));
    expect(await screen.findByText("Version 0.2.0 is ready to install")).toBeDefined();
    await expectAccessible();
    // It stays visible on the other pages.
    press("1");
    expect(ipc.installUpdate).not.toHaveBeenCalled();
    fireEvent.click(button("Install 0.2.0 and restart"));
    expect(await screen.findByText(/no valid signature/)).toBeDefined();
  });

  it("records typed values and refuses the ones that are not numbers", async () => {
    vi.mocked(ipc.addManualAccount).mockRejectedValue("invalid_reset");
    await start();
    press("n");
    fireEvent.click(button("Gemini"));
    const add = () =>
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" });
    type("Account name", "Web");
    const [hours, week] = screen.getAllByLabelText(/% left$/);
    if (!hours || !week) throw new Error("two limits expected");
    for (const wrong of ["abc", "-1", "101", "5.5"]) {
      fireEvent.change(week, { target: { value: wrong } });
      fireEvent.click(add());
      expect(screen.getByRole("alert").textContent).toMatch(/whole number/);
    }
    expect(ipc.addManualAccount).not.toHaveBeenCalled();
    fireEvent.change(week, { target: { value: "60" } });
    const reset = pick(/^Week.*resets on$/);
    fireEvent.click(reset.getByRole("button", { current: "date" }));
    const choose = (list: string, value: string) =>
      fireEvent.click(within(reset.getByRole("radiogroup", { name: list })).getByLabelText(value));
    choose("Hour", "3");
    choose("AM/PM", "AM");
    choose("Minutes", "04");
    fireEvent.click(reset.getByRole("button", { name: "Done" }));
    const at = new Date();
    at.setHours(3, 4, 0, 0);
    await expectAccessible();
    fireEvent.click(add());
    expect(await screen.findByText(/must be in the future/)).toBeDefined();
    expect(ipc.addManualAccount).toHaveBeenCalledWith("gemini-web", "Web", [
      { limit: "weekly", percentLeft: 60, resetsAt: at.getTime() },
    ]);
  });
});

describe("one account", () => {
  it("offers a new key first when the old one is not valid", async () => {
    accounts = all().map((account) =>
      account.alias === "Second" ? { ...account, error: "auth_expired" } : account,
    );
    await start();
    expect(screen.getByText(/no longer accepts this connection/)).toBeDefined();
    fireEvent.click(button("Second"));
    // Without opening any other part.
    expect(button("Change key")).toBeDefined();
    await expectAccessible();
  });

  const openAccount = async (name: string) => {
    accounts = all();
    await start();
    fireEvent.click(button(name));
    view("Account");
  };

  it("asks before deleting and puts the focus on Cancel", async () => {
    vi.mocked(ipc.deleteAccount).mockResolvedValue(undefined);
    await openAccount("Personal");
    fireEvent.click(button("Delete account…"));
    expect(ipc.deleteAccount).not.toHaveBeenCalled();
    expect(screen.getByText(/Earlier backups/)).toBeDefined();
    expect(document.activeElement).toBe(button("Cancel"));
    await expectAccessible();
    fireEvent.click(button("Cancel"));
    expect(document.activeElement).toBe(button("Delete account…"));
    fireEvent.click(button("Delete account…"));
    fireEvent.click(button("Delete"));
    await waitFor(() => {
      expect(opened()).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    });
    expect(ipc.deleteAccount).toHaveBeenCalledExactlyOnceWith("personal", false);
  });

  it("stays open when the deletion stops", async () => {
    vi.mocked(ipc.deleteAccount).mockRejectedValue("deletion_stopped");
    await openAccount("Personal");
    fireEvent.click(button("Delete account…"));
    fireEvent.click(button("Delete"));
    expect(await screen.findByText(/still in the list/)).toBeDefined();
  });

  it("offers to delete anyway only when the session cannot be closed", async () => {
    vi.mocked(ipc.deleteAccount).mockRejectedValueOnce("session_open");
    vi.mocked(ipc.deleteAccount).mockResolvedValueOnce(undefined);
    vi.mocked(ipc.signInAgain).mockRejectedValue("other_account");
    accounts = all().map((account) => ({ ...account, provider: "openai-codex" }));
    await start();
    fireEvent.click(button("Personal"));
    view("Account");
    fireEvent.click(button("Sign in again"));
    expect(await screen.findByText(/a different account/)).toBeDefined();
    fireEvent.click(button("Delete account…"));
    fireEvent.click(button("Delete"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete anyway" }));
    await waitFor(() => {
      expect(ipc.deleteAccount).toHaveBeenLastCalledWith("personal", true);
    });
  });

  it("renames, pauses and replaces the key", async () => {
    vi.mocked(ipc.updateAccount).mockResolvedValue(undefined);
    vi.mocked(ipc.replaceKey).mockRejectedValue("cancelled");
    await openAccount("Second");
    fireEvent.click(screen.getByLabelText("Automatic sync"));
    expect(ipc.updateAccount).toHaveBeenLastCalledWith("second", "Second", true);
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Home" } });
    fireEvent.click(button("Save name"));
    expect(ipc.updateAccount).toHaveBeenLastCalledWith("second", "Home", false);
    await waitFor(() => {
      fireEvent.click(button("Change key"));
      expect(ipc.replaceKey).toHaveBeenCalledWith("second");
    });
    expect(await screen.findByText(/You cancelled/)).toBeDefined();
  });

  it("offers typed values only for manual accounts", async () => {
    await openAccount("Personal");
    expect(screen.queryByRole("heading", { name: "Update values" })).toBeNull();
    fireEvent.click(button(/^Gemini web/));
    const values = await unfold("Update values");
    expect(values.getAllByLabelText(/% left$/)).toHaveLength(2);
    view("Account");
    expect(screen.queryByRole("button", { name: "Change key" })).toBeNull();
    await expectAccessible();
  });
});

describe("problems", () => {
  it.each(["damaged", "newer", "unavailable"] as const)("explains %s data", async (storage) => {
    vi.mocked(ipc.getAppInfo).mockResolvedValue({ ...info, storage });
    vi.mocked(ipc.listOverview).mockRejectedValue("storage");
    render(<App initial={initial} />);
    expect(
      await screen.findByText(
        /^(Argos's data is damaged|Argos can't open its data|This data is from a newer version of Argos)$/,
      ),
    ).toBeDefined();
    expect(screen.queryByRole("button", { name: "Start over" }) !== null).toBe(
      storage === "damaged",
    );
    await expectAccessible();
  });

  it("restores a backup when there is one", async () => {
    vi.mocked(ipc.getAppInfo).mockResolvedValue({ ...info, storage: "damaged", backupAt: 0 });
    vi.mocked(ipc.listOverview).mockRejectedValue("storage");
    vi.mocked(ipc.repairStorage).mockRejectedValue("storage");
    render(<App initial={initial} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Restore the backup from/ }));
    expect(await screen.findByText("Argos's data couldn't be changed.")).toBeDefined();
  });

  it("says that there is no connection only when every account says so", async () => {
    accounts = all().map((account) => ({ ...account, error: "offline" }));
    await start();
    expect(screen.getByText("For now, you're seeing the last saved data.")).toBeDefined();
    accounts = accounts.map((account, i) => (i === 0 ? { ...account, error: null } : account));
    act(changed);
    await waitFor(() => {
      expect(screen.queryByText("For now, you're seeing the last saved data.")).toBeNull();
    });
  });
});

describe("Settings", () => {
  it("saves a preference and applies the language", async () => {
    vi.mocked(ipc.setPreferences).mockResolvedValue({
      preferences: { theme: "dark", language: "es", hours24: null },
      locale: "es",
    });
    await start();
    press("2");
    type("Language", "es");
    expect(await screen.findByText("Guardado")).toBeDefined();
    expect(ipc.setPreferences).toHaveBeenCalledWith({
      theme: "dark",
      language: "es",
      hours24: null,
    });
    expect(document.documentElement.lang).toBe("es");
    expect(screen.getByLabelText<HTMLSelectElement>("Idioma").value).toBe("es");
    await expectAccessible();
  });

  it("keeps the old value when saving fails", async () => {
    vi.mocked(ipc.setPreferences).mockRejectedValue("storage");
    vi.mocked(ipc.setAutostart).mockRejectedValue("autostart");
    await start();
    press("2");
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(await screen.findByText(/couldn't be saved/)).toBeDefined();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Dark" }).checked).toBe(true);
    const autostart = screen.getByLabelText<HTMLInputElement>(/Start with Windows/);
    await waitFor(() => {
      expect(autostart.disabled).toBe(false);
    });
    fireEvent.click(autostart);
    expect(await screen.findByText("Windows didn't accept the change.")).toBeDefined();
    expect(autostart.checked).toBe(false);
  });
});

describe("Popover", () => {
  it("keeps the pause visible after a manual sync message expires", async () => {
    vi.mocked(ipc.listOverview).mockResolvedValue({
      accounts: all().slice(0, 1),
      alerts: [],
      paused: true,
    });
    vi.mocked(ipc.syncAccount).mockResolvedValueOnce("updated");
    render(<Popover />);
    const sync = await screen.findByRole("button", { name: "Sync" });
    vi.useFakeTimers();
    try {
      await act(() => {
        fireEvent.click(sync);
        return Promise.resolve();
      });
      expect(screen.getByText("Account updated")).toBeDefined();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000);
      });
      expect(screen.getByText("Automatic sync is paused.")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("includes the limit and amount in the focused tray row description", async () => {
    accounts = all().slice(0, 1);
    render(<Popover />);
    expect(
      await screen.findByRole("button", {
        name: /Personal$/,
        description: /Weekly.*41% left.*resets in/i,
      }),
    ).toBeDefined();
  });

  it("keeps resume available if saving fails", async () => {
    vi.mocked(ipc.listOverview).mockResolvedValue({ accounts: all(), alerts: [], paused: true });
    vi.mocked(ipc.setMonitoringPaused).mockRejectedValueOnce("storage");
    render(<Popover />);
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    expect(await screen.findByText("Couldn't resume automatic sync.")).toBeDefined();
    expect(button("Resume").disabled).toBe(false);
  });

  it("shows one line for each account with its tightest limit", async () => {
    accounts = all();
    vi.mocked(ipc.setMonitoringPaused).mockResolvedValue(undefined);
    render(<Popover />);
    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(accounts.length);
    });
    const line = (name: string) => screen.getByText(name).closest("li")?.textContent;
    expect(line("Personal")).toContain("41% left");
    // A problem does not hide the limit, its reset or the age.
    expect(line("Claude Pro")).toMatch(
      /5 hours.*resets in 5\d min.*No connection.*not updated for 3 hr/i,
    );
    expect(line("Study")).toContain("Used up");
    expect(line("Google")).toContain("Unknown");
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.getAllByRole("listitem")[0]?.textContent).toContain("After a reset");
    fireEvent.click(button("Pause"));
    expect(ipc.setMonitoringPaused).toHaveBeenCalledWith(true);
    await expectAccessible();
  });

  it("opens the main window or one account, and closes with Escape", async () => {
    accounts = all();
    vi.mocked(ipc.openDashboard).mockResolvedValue(undefined);
    vi.mocked(ipc.hidePopover).mockResolvedValue(undefined);
    render(<Popover />);
    fireEvent.click(await screen.findByRole("button", { name: /Study$/ }));
    expect(ipc.openDashboard).toHaveBeenLastCalledWith("study");
    fireEvent.click(button("Open Argos"));
    expect(ipc.openDashboard).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(ipc.hidePopover).toHaveBeenCalledOnce();
  });
});
