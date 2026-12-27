import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SAMPLE } from "../../dev/sample";
import { initI18n } from "../i18n";
import { AccountList } from "./AccountList";

const NOW = new Date(2026, 11, 21, 12, 0).getTime();

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  return initI18n("en");
});
afterEach(cleanup);

const renderAll = (onOpen: (id: string) => void = () => undefined) =>
  render(
    <main>
      <AccountList accounts={SAMPLE(NOW)} now={NOW} selected="study" onOpen={onOpen} />
    </main>,
  );
const row = (name: string) =>
  within(screen.getByRole("button", { name }).closest("li") ?? document.body);

describe("account list", () => {
  it("describes the provider, quota and reset when focusing an account", () => {
    renderAll();
    expect(
      screen.getByRole("button", {
        name: "Personal",
        description: /Codex.*Weekly.*41% left.*resets in/i,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Claude Pro", description: /No connection.*55% left/i }),
    ).toBeDefined();
  });

  it("shows one percentage for each account: the limit that stops it first", () => {
    renderAll();
    expect(row("Personal").getAllByText(/% left/)).toHaveLength(1);
    expect(row("Personal").getByText("41% left")).toBeDefined();
    expect(row("Personal").getByText("Weekly")).toBeDefined();
    expect(row("Personal").getByText("resets in 3 days")).toBeDefined();
  });

  it("says when a used up account comes back", () => {
    renderAll();
    expect(row("Study").getByText("Used up")).toBeDefined();
    expect(row("Study").getByText(/^today 12:38/)).toBeDefined();
  });

  it("never shows a number for what nobody knows", () => {
    renderAll();
    for (const name of ["Google", "After a reset"]) {
      expect(row(name).getByText("Unknown")).toBeDefined();
      expect(row(name).queryByText(/%/)).toBeNull();
    }
  });

  it("shows only what is out of the ordinary below the name", () => {
    renderAll();
    expect(row("Personal").queryByText(/ago/)).toBeNull();
    expect(row("Personal").queryByText("Official")).toBeNull();
    expect(row("Claude Pro").getByText("not updated for 3 hr")).toBeDefined();
    expect(row("Claude Pro").getByText("No connection.")).toBeDefined();
    expect(row("After a reset").getByText("already reset, waiting for an update")).toBeDefined();
    expect(row("Google").getByText("not synced yet")).toBeDefined();
    expect(row(LONG).getByText("Manual")).toBeDefined();
  });

  it("says that other limits are unknown and that an account is paused", () => {
    const [first] = SAMPLE(NOW);
    if (first === undefined) throw new Error("an account expected");
    const account = { ...first, paused: true, summary: { ...first.summary, incomplete: true } };
    render(<AccountList accounts={[account]} now={NOW} onOpen={() => undefined} />);
    expect(row("Personal").getByText("another limit has no data")).toBeDefined();
    expect(row("Personal").getByText("Paused")).toBeDefined();
  });

  it("keeps each account in its place, whatever is left", () => {
    const names = () => screen.getAllByRole("button").map(({ textContent }) => textContent);
    const { unmount } = renderAll();
    const before = names();
    expect(before.slice(0, 4)).toEqual(["After a reset", "Claude Pro", "Personal", "Study"]);
    unmount();
    const changed = SAMPLE(NOW)
      .reverse()
      .map((a, i) => ({ ...a, summary: { ...a.summary, left: i * 10 } }));
    render(<AccountList accounts={changed} now={NOW} onOpen={() => undefined} />);
    expect(names()).toEqual(before);
  });

  it("opens the account of the row and marks the one that is open", () => {
    const onOpen = vi.fn();
    renderAll(onOpen);
    fireEvent.click(screen.getByRole("button", { name: "Personal" }));
    expect(onOpen).toHaveBeenCalledWith("personal");
    expect(screen.getByRole("button", { current: true }).textContent).toBe("Study");
  });

  it("tells the moment of the reset on the button, which covers the whole row", () => {
    renderAll();
    const hint = (name: string) => screen.getByRole("button", { name }).title;
    expect(hint("Study")).toMatch(/^Resets: today 12:38/);
    expect(hint("Google")).toBe("The amount left is unknown");
  });

  it("moves between the accounts with the arrows, Home and End", () => {
    renderAll();
    const buttons = screen.getAllByRole("button");
    const press = (key: string, more = {}) =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
    const at = () => buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[0]?.focus();
    press("ArrowDown");
    expect(at()).toBe(1);
    press("End");
    expect(at()).toBe(buttons.length - 1);
    press("ArrowDown");
    expect(at()).toBe(buttons.length - 1);
    press("Home");
    press("ArrowUp");
    expect(at()).toBe(0);
    press("ArrowDown", { ctrlKey: true });
    expect(at()).toBe(0);
  });

  it("brings the full row into view on keyboard focus", () => {
    renderAll();
    const target = screen.getByRole("button", { name: "Study" });
    const item = target.closest("li") ?? expect.fail();
    const scroll = vi.fn();
    item.scrollIntoView = scroll;
    target.focus();
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("has no detectable accessibility problems", async () => {
    const { container } = renderAll();
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});

const LONG = "Gemini web, an account with a very long name to see how it wraps";
