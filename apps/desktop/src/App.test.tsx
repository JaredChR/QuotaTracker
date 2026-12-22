import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import type { Preferences } from "./generated/Preferences";
import { initI18n } from "./i18n";
import { getAppInfo, hidePopover, openDashboard, setPreferences } from "./ipc";
import { Popover } from "./Popover";

vi.mock("./ipc", () => ({
  getAppInfo: vi.fn(),
  setPreferences: vi.fn(),
  openDashboard: vi.fn(),
  hidePopover: vi.fn(),
}));

const initial: Preferences = { theme: "dark", language: "auto" };
// jsdom has no layout, so contrast is checked separately on the design tokens.
const problems = async (container: Element) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations;

beforeEach(async () => {
  vi.mocked(getAppInfo).mockResolvedValue({ version: "1.2.3", storage: "ready" });
  await initI18n("en");
});
afterEach(cleanup);

describe("App", () => {
  it("shows the empty state in Spanish with the version", async () => {
    await initI18n("es");
    render(<App initial={initial} />);
    expect(screen.getByText("Mira cuánta cuota te queda")).toBeDefined();
    expect(await screen.findByText("Versión 1.2.3")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stays usable when the core does not answer", () => {
    vi.mocked(getAppInfo).mockRejectedValue(new Error("offline"));
    render(<App initial={initial} />);
    expect(screen.getByRole("heading", { level: 1 })).toBeDefined();
    expect(screen.queryByText(/Version/)).toBeNull();
  });

  it.each(["damaged", "newer", "unavailable"] as const)("explains %s data", async (storage) => {
    vi.mocked(getAppInfo).mockResolvedValue({ version: "1.2.3", storage });
    const { container } = render(<App initial={initial} />);
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(await problems(container)).toEqual([]);
  });

  it("changes page with the mouse and with the keyboard", () => {
    render(<App initial={initial} />);
    const current = () => document.querySelector("[aria-current=page]")?.textContent;
    fireEvent.click(screen.getByRole("button", { name: /Settings/ }));
    expect(current()).toMatch(/Settings/);
    fireEvent.keyDown(window, { key: "2", ctrlKey: true });
    expect(current()).toMatch(/Accounts/);
    expect(document.activeElement?.tagName).toBe("H1");
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.keyDown(window, { key: "9", ctrlKey: true });
    expect(current()).toMatch(/Accounts/);
  });

  it("saves a preference and applies the language", async () => {
    vi.mocked(setPreferences).mockResolvedValue({
      preferences: { theme: "dark", language: "es" },
      locale: "es",
    });
    const { container } = render(<App initial={initial} />);
    fireEvent.keyDown(window, { key: "3", ctrlKey: true });
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "es" } });
    expect(await screen.findByText("Guardado")).toBeDefined();
    expect(setPreferences).toHaveBeenCalledWith({ theme: "dark", language: "es" });
    expect(document.documentElement.lang).toBe("es");
    expect(screen.getByLabelText<HTMLSelectElement>("Idioma").value).toBe("es");
    expect(await problems(container)).toEqual([]);
  });

  it("keeps the old value when saving fails", async () => {
    vi.mocked(setPreferences).mockRejectedValue("storage");
    render(<App initial={initial} />);
    fireEvent.keyDown(window, { key: "3", ctrlKey: true });
    fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "light" } });
    expect(await screen.findByText(/could not be saved/)).toBeDefined();
    expect(screen.getByLabelText<HTMLSelectElement>("Theme").value).toBe("dark");
  });
});

describe("Popover", () => {
  it("opens the main window and closes with Escape", async () => {
    vi.mocked(openDashboard).mockResolvedValue(undefined);
    vi.mocked(hidePopover).mockResolvedValue(undefined);
    const { container } = render(<Popover />);
    fireEvent.click(screen.getByRole("button", { name: "Open Cupo" }));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(openDashboard).toHaveBeenCalledOnce();
    });
    expect(hidePopover).toHaveBeenCalledOnce();
    expect(await problems(container)).toEqual([]);
  });
});
