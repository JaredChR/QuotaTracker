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

vi.mock("./ipc");

const initial: Preferences = { theme: "dark", language: "auto" };
const info: AppInfo = { version: "1.2.3", storage: "ready", backupAt: null };
const all = () => SAMPLE(Date.now());
let accounts: AccountView[] = [];
let alerts: AlertView[] = [];
let changed = () => {
  // Set when the page starts to listen.
};
const press = (key: string) => fireEvent.keyDown(window, { key, ctrlKey: true });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
// jsdom has no layout, so contrast is checked separately on the design tokens.
const expectAccessible = async () => {
  const { violations } = await axe.run(document.body, {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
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
  vi.mocked(ipc.statusLineChange).mockResolvedValue(null);
  vi.mocked(ipc.getTool).mockResolvedValue({ path: "C:/tool.exe", before: null });
  vi.mocked(ipc.getAppInfo).mockResolvedValue(info);
  vi.mocked(ipc.recommend).mockResolvedValue({ best: [], reasons: [], skipped: [], groups: [] });
  vi.mocked(ipc.getAdvisor).mockResolvedValue([]);
  vi.mocked(ipc.takeAccount).mockResolvedValue(null);
  vi.mocked(ipc.onAccountAsked).mockResolvedValue(() => undefined);
  vi.mocked(ipc.listPlans).mockImplementation(() =>
    Promise.resolve(
      accounts.map(({ id }) => ({ account: id, subscription: null, reserve: 0, priority: 2 })),
    ),
  );
  vi.mocked(ipc.getAutostart).mockResolvedValue(false);
  vi.mocked(ipc.getUpdates).mockResolvedValue({
    automatic: false,
    available: null,
    checkedAt: null,
  });
  vi.mocked(ipc.onUpdateChanged).mockResolvedValue(() => undefined);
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
    expect(await screen.findByText("Mira cuánta cuota te queda")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("answers the main question without a click", async () => {
    accounts = all();
    await start();
    const row = within(button("Personal").closest("tr") ?? document.body);
    expect(row.getByText("41% left")).toBeDefined();
    expect(row.getByText("resets in 2 hr 14 min")).toBeDefined();
    const title = () => screen.getByRole("heading", { level: 1 }).textContent;
    await waitFor(() => {
      expect(title()).toBe("The next one back is Codex Study");
    });
    expect(screen.getByText(/^Back in 3\d min, /)).toBeDefined();
    await expectAccessible();
  });

  it("says which reserve is left when nothing else is", async () => {
    accounts = all();
    const reserved = (index: number) => ({
      account: accounts[index]?.id ?? "",
      why: "reserved" as const,
    });
    const advice = { best: [], reasons: [], groups: [] };
    vi.mocked(ipc.recommend).mockResolvedValueOnce({ ...advice, skipped: [reserved(0)] });
    const { unmount } = await start();
    expect(await screen.findByText("Only your reserve is left in Codex Personal")).toBeDefined();
    expect(screen.getByText(/^The next one back is Codex Study, in 3\d min/)).toBeDefined();
    unmount();
    vi.mocked(ipc.recommend).mockRejectedValueOnce("storage");
    await start();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Overview");
  });

  it("opens the account that the popover asked for", async () => {
    accounts = all();
    vi.mocked(ipc.takeAccount).mockResolvedValue("study");
    await start();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Study");
  });

  it("reads the accounts again after a change and drops late answers", async () => {
    await start();
    let late: (value: Overview) => void = () => undefined;
    vi.mocked(ipc.listOverview).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve;
        }),
    );
    act(changed);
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

  it("tells what happened until it is dismissed", async () => {
    accounts = all();
    const account = accounts[0]?.id ?? "";
    const alert = (more: Partial<AlertView>): AlertView => ({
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
    expect(screen.getByText("10% or less is left of the 5-hour limit")).toBeDefined();
    expect(screen.queryByText(/started again/)).toBeNull();
    fireEvent.click(button("Show all 4"));
    expect(screen.getByText("The weekly limit (Gemini) started again")).toBeDefined();
    expect(screen.getByText("Its session ended. Sign in again")).toBeDefined();
    expect(screen.getByText("4 alerts")).toBeDefined();
    await expectAccessible();
    vi.mocked(ipc.dismissAlerts).mockResolvedValue(undefined);
    fireEvent.click(button("Dismiss"));
    expect(ipc.dismissAlerts).toHaveBeenCalledOnce();
    alerts = [];
    act(changed);
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Alerts" })).toBeNull();
    });
  });

  it("saves what the user wants to be told", async () => {
    await start();
    press("4");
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
    fireEvent.change(await screen.findByLabelText("To"), { target: { value: "07:30" } });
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
    await screen.findByText(/could not/i);
    expect(check("50%").checked).toBe(true);
  });

  it("changes page with the mouse and with the keyboard", async () => {
    await start();
    const current = () => document.querySelector("[aria-current=page]")?.textContent;
    fireEvent.click(button(/Settings/));
    expect(current()).toMatch(/Settings/);
    press("2");
    expect(current()).toMatch(/Accounts/);
    expect(document.activeElement?.tagName).toBe("H1");
    fireEvent.keyDown(window, { key: "1" });
    press("9");
    expect(current()).toMatch(/Accounts/);
  });

  it("syncs with the keyboard and says how it ended", async () => {
    accounts = all();
    vi.mocked(ipc.syncAccounts).mockResolvedValue(["updated", "failed", "too_soon"]);
    await start();
    // The browser would reload the page.
    expect(press("r")).toBe(false);
    press("r");
    expect(await screen.findByText("Some accounts could not sync")).toBeDefined();
    expect(ipc.syncAccounts).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("shows good news for a moment, and bad news until the next sync", async () => {
    accounts = all();
    vi.mocked(ipc.syncAccounts)
      .mockResolvedValueOnce(["updated"])
      .mockResolvedValueOnce(["failed"]);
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
      expect(screen.getByText("Up to date")).toBeDefined();
      await later();
      expect(screen.queryByText("Up to date")).toBeNull();
      await sync();
      await later();
      expect(screen.getByText("Some accounts could not sync")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes away the advice to wait when it is no longer true", async () => {
    accounts = all();
    vi.mocked(ipc.syncAccounts).mockResolvedValue(["too_soon"]);
    await start();
    vi.useFakeTimers();
    try {
      await act(async () => {
        press("r");
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(screen.getByText(/Wait 30 seconds/)).toBeDefined();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7_000);
      });
      expect(screen.queryByText(/Wait 30 seconds/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says how to get the first value of Claude", async () => {
    accounts = all()
      .filter(({ provider }) => provider === "anthropic-claude")
      .slice(0, 1)
      .map((a) => ({ ...a, windows: [], error: null, observedAt: null, freshness: "never" }));
    await start();
    expect(screen.getByText("Use it in a terminal")).toBeDefined();
    fireEvent.click(button("Claude Pro"));
    expect(screen.getByText(/Open a terminal, type claude and send a message/)).toBeDefined();
  });

  it("names the group of models only when an account has several", async () => {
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
    expect(screen.getByText("Gemini Models")).toBeDefined();
    expect(screen.getByText("Claude and GPT")).toBeDefined();
  });

  it("says on the page of an account how its sync ended", async () => {
    accounts = all();
    vi.mocked(ipc.syncAccounts).mockResolvedValue(["failed"]);
    await start();
    fireEvent.click(button("Personal"));
    fireEvent.click(button("Sync"));
    expect(await screen.findByText("Some accounts could not sync")).toBeDefined();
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
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Study");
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
    const selected = () => screen.getByRole("option", { selected: true }).textContent;
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(selected()).toBe("Pause automatic sync");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(selected()).toBe("Go to Overview");
  });
});

describe("adding an account", () => {
  it("connects with a key that never reaches the page", async () => {
    vi.mocked(ipc.connectWithKey).mockRejectedValueOnce("key_rejected");
    vi.mocked(ipc.connectWithKey).mockResolvedValueOnce("personal");
    await start();
    press("n");
    fireEvent.click(button("OpenCode Go"));
    expect(document.activeElement).toBe(screen.getByLabelText("Name to recognise it"));
    type("Name to recognise it", "Personal");
    expect(document.querySelector("input[type=password]")).toBeNull();
    await expectAccessible();
    fireEvent.click(button("Enter key"));
    expect(await screen.findByText(/does not accept this key/)).toBeDefined();
    accounts = all();
    act(changed);
    fireEvent.click(button("Enter key"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Personal");
    });
    expect(ipc.connectWithKey).toHaveBeenLastCalledWith("opencode-go", "Personal");
  });

  it("signs in to Codex with the browser, after the notice, and can be cancelled", async () => {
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
    expect(screen.getByText(/About the terms/)).toBeDefined();
    type("Name to recognise it", "Work");
    fireEvent.click(button("Sign in with the browser"));
    expect(ipc.connectWithBrowser).toHaveBeenCalledWith("openai-codex", "Work");
    expect(screen.queryByRole("button", { name: "Sign in with the browser" })).toBeNull();
    await expectAccessible();
    fireEvent.click(button("Cancel"));
    expect(await screen.findByText(/You cancelled/)).toBeDefined();
    expect(button("Sign in with the browser")).toBeDefined();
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
    expect(screen.getByText(/broad permissions/)).toBeDefined();
    fireEvent.click(button("Sign in with the browser"));
    act(() => {
      show({ page: "https://github.com/login/device", code: "AB12-CD34" });
    });
    expect(screen.getByText("AB12-CD34")).toBeDefined();
    await expectAccessible();
  });

  it("changes the settings of Claude Code only after showing the change", async () => {
    vi.mocked(ipc.statusLineChange).mockRejectedValueOnce("status_line_off");
    await start();
    press("n");
    fireEvent.click(button("Claude"));
    expect(await screen.findByText(/turn off every status line/)).toBeDefined();
    const accept = () => button("Change the settings and add");
    expect(accept().disabled).toBe(true);

    vi.mocked(ipc.statusLineChange).mockResolvedValue({
      file: "C:/x/settings.json",
      before: "mine",
      after: "{}",
    });
    fireEvent.click(button("Other provider"));
    fireEvent.click(button("Claude"));
    expect(await screen.findByText("C:/x/settings.json")).toBeDefined();
    expect(screen.getByText(/stays visible: mine/)).toBeDefined();
    await expectAccessible();
    vi.mocked(ipc.connectLocal).mockRejectedValueOnce("account_in_use");
    fireEvent.click(accept());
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
    expect(screen.queryByRole("button", { name: "Sync" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Sign in again|Replace key/ })).toBeNull();
    expect(screen.getByText(/its status line each time/)).toBeDefined();
  });

  it("recommends an account and says why", async () => {
    accounts = all();
    const [first, second, third] = accounts;
    const at = Date.now() + 60 * 60_000 + 30_000;
    vi.mocked(ipc.getAdvisor).mockResolvedValue([{ task: "planning", provider: "openai-codex" }]);
    vi.mocked(ipc.recommend).mockResolvedValue({
      best: [
        { account: first?.id ?? "", left: 68.4, resetsAt: at },
        { account: second?.id ?? "", left: 0.4, resetsAt: null },
      ],
      reasons: ["preferred", "more_left"],
      skipped: [{ account: third?.id ?? "", why: "reserved" }],
      groups: ["Gemini"],
    });
    await start();
    expect(await screen.findByRole("heading", { name: "Use Codex Personal" })).toBeDefined();
    expect(screen.getByText(/^Weekly limit: 68% left, resets in 1 hr/)).toBeDefined();
    // It goes first and is not repeated below.
    expect(screen.getAllByRole("button", { name: "Personal" })).toHaveLength(1);
    expect(screen.getAllByRole("row")[1]?.contains(button("Personal"))).toBe(true);
    fireEvent.click(button("Why"));
    expect(screen.getByText(/You prefer this provider.*It has more left/)).toBeDefined();
    expect(screen.getByText(/^, <1% left/)).toBeDefined();
    expect(screen.getByText(/only your reserve is left/)).toBeDefined();
    await expectAccessible();
    type("with the model", "Gemini");
    fireEvent.change(await screen.findByLabelText("Best for"), {
      target: { value: "code_review" },
    });
    await waitFor(() => {
      expect(ipc.recommend).toHaveBeenLastCalledWith("code_review", "Gemini");
    });
  });

  it("shows history, resets, spending and exports", async () => {
    accounts = all().slice(0, 2);
    const [first, second] = accounts;
    const local = new Date();
    const today = [local.getFullYear(), local.getMonth() + 1, local.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
    const limit = { account: first?.id ?? "", window: "w", name: { kind: "weekly" }, group: null };
    const from = Date.now() + 60 * 60_000;
    vi.mocked(ipc.listLimits).mockResolvedValue([
      { ...limit, peak: 59, exhausted: 3, projection: { kind: "runs_out", from, to: null } },
      { ...limit, window: "x", peak: null, exhausted: 0, projection: { kind: "unknown" } },
    ] as Awaited<ReturnType<typeof ipc.listLimits>>);
    vi.mocked(ipc.limitHistory).mockResolvedValue({
      days: [{ day: today, used: 59, exhausted: 2 }],
      hours: Array.from({ length: 24 }, (_, hour) => (hour === 9 ? 30 : hour === 10 ? 10 : 0)),
    });
    const subscription = {
      plan: "Plus",
      kind: "student",
      priceMinor: 1999,
      currency: "USD",
      billing: "monthly",
      renewsOn: null,
    } as const;
    vi.mocked(ipc.listPlans).mockResolvedValue([
      { account: first?.id ?? "", subscription, reserve: 0, priority: 2 },
      { account: second?.id ?? "", subscription: null, reserve: 0, priority: 2 },
    ]);
    vi.mocked(ipc.exportHistory).mockResolvedValue("C:/Downloads/argos.csv");
    await start();
    press("3");
    expect(await screen.findByText(/Could run out from/)).toBeDefined();
    expect(screen.getByText("Not enough recent data")).toBeDefined();
    await screen.findAllByRole("figure");
    const [use, hours] = screen.getAllByRole("table", { hidden: true }).slice(1, 3);
    const rows = within(use ?? document.body).getAllByRole("row", { hidden: true });
    // The heading and a week, although only today has a value.
    expect(rows).toHaveLength(8);
    expect(rows.at(-1)?.textContent).toContain("59%, used up 2 times");
    expect(rows.at(-2)?.textContent).toContain("no data");
    expect(within(hours ?? document.body).getByText("75%")).toBeDefined();
    expect(screen.getByText("Plus, Student")).toBeDefined();
    expect(screen.getByText("Total: $19.99 a month, $239.88 a year")).toBeDefined();
    await expectAccessible();

    const [chart, peak] = screen.getAllByRole("figure");
    expect(chart?.querySelector("strong")?.textContent).toBe("59%");
    expect(peak?.querySelector("strong")?.textContent).toBe("09:00");
    expect(chart?.querySelectorAll(".no-data")).toHaveLength(1);
    const column = chart?.querySelectorAll("[data-column]")[0];
    fireEvent.pointerEnter(column ?? document.body);
    expect(chart?.querySelector("[data-readout]")?.textContent).toContain("no data");
    const choose = (name: string) => {
      fireEvent.click(screen.getByRole("radio", { name }));
    };
    choose("Month");
    expect(within(chart ?? document.body).getByText(/^the highest value/)).toBeDefined();
    const history = within(
      screen.getByRole("heading", { name: "History" }).closest("section") ?? document.body,
    );
    fireEvent.click(history.getAllByRole("radio")[1] ?? document.body);
    await waitFor(() => {
      expect(ipc.limitHistory).toHaveBeenLastCalledWith(first?.id, "x");
    });
    fireEvent.click(button("Export CSV"));
    expect(await screen.findByText("Saved in C:/Downloads/argos.csv")).toBeDefined();
    expect(ipc.exportHistory).toHaveBeenCalledWith("csv");
  });

  it("opens the history of the account that asks for it", async () => {
    accounts = all().slice(0, 2);
    vi.mocked(ipc.listLimits).mockResolvedValue(
      accounts.map(({ id: account }) => ({
        account,
        window: "w",
        name: { kind: "weekly" },
        group: null,
        peak: 10,
        exhausted: 0,
        projection: { kind: "lasts" },
      })),
    );
    vi.mocked(ipc.limitHistory).mockResolvedValue({ days: [], hours: [] });
    await start();
    fireEvent.click(button("Study"));
    fireEvent.click(button("Show history"));
    await waitFor(() => {
      expect(ipc.limitHistory).toHaveBeenLastCalledWith(accounts[1]?.id, "w");
    });
  });

  it("keeps the plan and the rule of an account", async () => {
    accounts = all().slice(0, 1);
    const [first] = accounts;
    const id = first?.id ?? "";
    vi.mocked(ipc.setSubscription).mockResolvedValue(undefined);
    vi.mocked(ipc.setAccountRule).mockResolvedValue(undefined);
    await start();
    fireEvent.click(button(first?.alias ?? ""));
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Name of the plan"));
    type("Name of the plan", "Plus");
    type("Price", "19.999");
    const save = (name: string) =>
      within(screen.getByRole("heading", { name }).closest("section") ?? document.body).getByRole(
        "button",
        { name: "Save" },
      );
    fireEvent.click(save("Plan"));
    expect(await screen.findByText(/Write a price such as/)).toBeDefined();
    expect(ipc.setSubscription).not.toHaveBeenCalled();
    type("Price", "19.99");
    type("Currency (three letters)", "eur");
    type("Renewal date", "2027-01-31");
    await expectAccessible();
    fireEvent.click(save("Plan"));
    await waitFor(() => {
      expect(ipc.setSubscription).toHaveBeenCalledWith(id, {
        plan: "Plus",
        kind: "paid",
        priceMinor: 1999,
        currency: "EUR",
        billing: "monthly",
        renewsOn: "2027-01-31",
      });
    });
    expect(await screen.findByText("Plus, Paid, \u20ac19.99 a month")).toBeDefined();
    fireEvent.click(button("Edit"));
    fireEvent.click(button("Remove plan data"));
    await waitFor(() => {
      expect(ipc.setSubscription).toHaveBeenLastCalledWith(id, null);
    });

    type("Reserve (%)", "101");
    expect((save("When to recommend it") as HTMLButtonElement).disabled).toBe(true);
    type("Reserve (%)", "20");
    type("Priority", "1");
    fireEvent.click(save("When to recommend it"));
    await waitFor(() => {
      expect(ipc.setAccountRule).toHaveBeenCalledWith(id, 20, 1);
    });
  });

  it("keeps the preferred provider of a task", async () => {
    vi.mocked(ipc.setAdvisor).mockResolvedValue(undefined);
    await start();
    const main = screen.getByRole("main");
    main.scrollTop = 300;
    press("4");
    await screen.findByLabelText("Planning");
    // A page starts at its top, with the focus on its title.
    expect(main.scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    type("Planning", "openai-codex");
    await waitFor(() => {
      expect(ipc.setAdvisor).toHaveBeenCalledWith([{ task: "planning", provider: "openai-codex" }]);
    });
    await expectAccessible();
  });

  it("says when the program or the settings of a provider changed", async () => {
    const [first] = all();
    const account = (provider: string) => ({
      ...(first ?? expect.fail()),
      id: provider,
      alias: provider,
      provider,
    });
    accounts = [account("openai-codex"), account("anthropic-claude")];
    vi.mocked(ipc.getTool).mockResolvedValue({ path: "C:/b.exe", before: "C:/a.exe" });
    vi.mocked(ipc.acceptTool).mockResolvedValue(undefined);
    await start();
    fireEvent.click(button("openai-codex"));
    expect(await screen.findByText(/another program: C:\/a.exe/)).toBeDefined();
    await expectAccessible();
    fireEvent.click(button("I know this change"));
    await waitFor(() => {
      expect(screen.queryByText(/another program/)).toBeNull();
    });
    expect(screen.getByText("Program: C:/b.exe")).toBeDefined();

    const change = { file: "C:/settings.json", before: null, after: "{}" };
    vi.mocked(ipc.statusLineChange).mockResolvedValue(change);
    vi.mocked(ipc.reconnectStatusLine).mockResolvedValue(undefined);
    press("1");
    fireEvent.click(button("anthropic-claude"));
    expect(await screen.findByText(/no longer runs Argos/)).toBeDefined();
    fireEvent.click(button("Change the settings again"));
    await waitFor(() => {
      expect(screen.queryByText(/no longer runs Argos/)).toBeNull();
    });
  });

  it("asks once about the daily check, and only with accounts", async () => {
    const undecided = { automatic: null, available: null, checkedAt: null };
    vi.mocked(ipc.getUpdates).mockResolvedValue(undecided);
    vi.mocked(ipc.setAutomaticUpdates).mockResolvedValue(undefined);
    const { unmount } = await start();
    expect(screen.queryByText("Look for new versions once a day?")).toBeNull();
    unmount();
    accounts = all();
    await start();
    expect(await screen.findByText("Look for new versions once a day?")).toBeDefined();
    await expectAccessible();
    fireEvent.click(button("No"));
    await waitFor(() => {
      expect(screen.queryByText("Look for new versions once a day?")).toBeNull();
    });
    expect(ipc.setAutomaticUpdates).toHaveBeenCalledExactlyOnceWith(false);
    expect(ipc.checkUpdates).not.toHaveBeenCalled();
  });

  it("finds a new version and installs it only after a click", async () => {
    const found = { automatic: false, available: "0.2.0", checkedAt: Date.now() };
    vi.mocked(ipc.checkUpdates).mockRejectedValueOnce("offline").mockResolvedValueOnce(found);
    vi.mocked(ipc.installUpdate).mockRejectedValue("update_refused");
    await start();
    press("4");
    fireEvent.click(await screen.findByRole("button", { name: "Look now" }));
    expect(await screen.findByText(/no connection/)).toBeDefined();
    fireEvent.click(button("Look now"));
    expect(await screen.findByText("There is a new version: 0.2.0")).toBeDefined();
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
    type("Name to recognise it", "Web");
    const [hours, week] = screen.getAllByLabelText("% left");
    if (!hours || !week) throw new Error("two limits expected");
    for (const wrong of ["abc", "-1", "101", "5.5"]) {
      fireEvent.change(week, { target: { value: wrong } });
      fireEvent.click(button("Add account"));
      expect(screen.getByRole("alert").textContent).toMatch(/whole number/);
    }
    expect(ipc.addManualAccount).not.toHaveBeenCalled();
    fireEvent.change(week, { target: { value: "60" } });
    const [, reset] = screen.getAllByLabelText("Resets on");
    if (reset) fireEvent.change(reset, { target: { value: "2030-01-02T03:04" } });
    await expectAccessible();
    fireEvent.click(button("Add account"));
    expect(await screen.findByText(/must be in the future/)).toBeDefined();
    expect(ipc.addManualAccount).toHaveBeenCalledWith("gemini-web", "Web", [
      { limit: "weekly", percentLeft: 60, resetsAt: new Date(2030, 0, 2, 3, 4).getTime() },
    ]);
  });
});

describe("one account", () => {
  it("leads from an invalid key to the account that needs a new one", async () => {
    accounts = all().map((account) =>
      account.alias === "Second" ? { ...account, error: "auth_expired" } : account,
    );
    await start();
    fireEvent.click(button("Change the key of Second"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Second");
    expect(button("Change key")).toBeDefined();
  });

  const openAccount = async (name: string) => {
    accounts = all();
    await start();
    press("2");
    fireEvent.click(button(`Open ${name}`));
  };

  it("asks before deleting and puts the focus on Cancel", async () => {
    vi.mocked(ipc.deleteAccount).mockResolvedValue(undefined);
    await openAccount("Personal");
    fireEvent.click(button("Delete account…"));
    expect(ipc.deleteAccount).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Cancel"));
    await expectAccessible();
    fireEvent.click(button("Cancel"));
    expect(document.activeElement).toBe(button("Delete account…"));
    fireEvent.click(button("Delete account…"));
    fireEvent.click(button("Delete"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Accounts");
    });
    expect(ipc.deleteAccount).toHaveBeenCalledExactlyOnceWith("personal", false);
  });

  it("stays open when the deletion stops", async () => {
    vi.mocked(ipc.deleteAccount).mockRejectedValue("deletion_stopped");
    await openAccount("Personal");
    fireEvent.click(button("Delete account…"));
    fireEvent.click(button("Delete"));
    expect(await screen.findByText(/still listed/)).toBeDefined();
  });

  it("offers to delete anyway only when the session cannot be closed", async () => {
    vi.mocked(ipc.deleteAccount).mockRejectedValueOnce("session_open");
    vi.mocked(ipc.deleteAccount).mockResolvedValueOnce(undefined);
    vi.mocked(ipc.signInAgain).mockRejectedValue("other_account");
    accounts = all().map((account) => ({ ...account, provider: "openai-codex" }));
    await start();
    fireEvent.click(button("Personal"));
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
    fireEvent.click(button("Pause"));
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
    fireEvent.click(button("Back to accounts"));
    fireEvent.click(button(/^Open Gemini web/));
    expect(screen.getByRole("heading", { name: "Update values" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Change key" })).toBeNull();
    await expectAccessible();
  });
});

describe("problems", () => {
  it.each(["damaged", "newer", "unavailable"] as const)("explains %s data", async (storage) => {
    vi.mocked(ipc.getAppInfo).mockResolvedValue({ ...info, storage });
    vi.mocked(ipc.listOverview).mockRejectedValue("storage");
    render(<App initial={initial} />);
    expect(await screen.findByText(/local data|newer version/i)).toBeDefined();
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
    expect(await screen.findByText("The local data could not be changed.")).toBeDefined();
  });

  it("says that there is no connection only when every account says so", async () => {
    accounts = all().map((account) => ({ ...account, error: "offline" }));
    await start();
    expect(screen.getByText("You see the last values and their age.")).toBeDefined();
    accounts = accounts.map((account, i) => (i === 0 ? { ...account, error: null } : account));
    act(changed);
    await waitFor(() => {
      expect(screen.queryByText("You see the last values and their age.")).toBeNull();
    });
  });
});

describe("Settings", () => {
  it("saves a preference and applies the language", async () => {
    vi.mocked(ipc.setPreferences).mockResolvedValue({
      preferences: { theme: "dark", language: "es" },
      locale: "es",
    });
    await start();
    press("4");
    type("Language", "es");
    expect(await screen.findByText("Guardado")).toBeDefined();
    expect(ipc.setPreferences).toHaveBeenCalledWith({ theme: "dark", language: "es" });
    expect(document.documentElement.lang).toBe("es");
    expect(screen.getByLabelText<HTMLSelectElement>("Idioma").value).toBe("es");
    await expectAccessible();
  });

  it("keeps the old value when saving fails", async () => {
    vi.mocked(ipc.setPreferences).mockRejectedValue("storage");
    vi.mocked(ipc.setAutostart).mockRejectedValue("autostart");
    await start();
    press("4");
    type("Theme", "light");
    expect(await screen.findByText(/could not be saved/)).toBeDefined();
    expect(screen.getByLabelText<HTMLSelectElement>("Theme").value).toBe("dark");
    const autostart = screen.getByLabelText<HTMLInputElement>(/Start with Windows/);
    await waitFor(() => {
      expect(autostart.disabled).toBe(false);
    });
    fireEvent.click(autostart);
    expect(await screen.findByText("Windows did not accept the change.")).toBeDefined();
    expect(autostart.checked).toBe(false);
  });
});

describe("Popover", () => {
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
      /5 hr limit.*resets in 5\d min.*No connection.*stale, 3 hr/i,
    );
    expect(line("Study")).toContain("Used up");
    expect(line("Google")).toContain("Unknown");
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
