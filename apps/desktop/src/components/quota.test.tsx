import { cleanup, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SAMPLE } from "../../dev/sample";
import { initI18n } from "../i18n";
import { levelOf } from "../model";
import { AccountTable } from "./AccountTable";
import { QuotaBar, QuotaText } from "./quota";

const NOW = new Date(2026, 11, 21, 12, 0).getTime();

beforeEach(() => initI18n("en"));
afterEach(cleanup);

const renderAll = () =>
  render(
    <main>
      <AccountTable accounts={SAMPLE(NOW)} now={NOW} onOpen={() => undefined} />
    </main>,
  );
const row = (name: string) =>
  within(screen.getByRole("button", { name }).closest("tr") ?? document.body);

describe("quota", () => {
  it("has a level for every limit", () => {
    expect([100, 26, 25, 11, 10, 0.1, 0, null].map(levelOf)).toEqual([
      "ok",
      "ok",
      "warn",
      "warn",
      "critical",
      "critical",
      "exhausted",
      "unknown",
    ]);
  });

  it("never rounds up and keeps 0 for a used up limit", () => {
    const text = (left: number | null) => {
      const { container, unmount } = render(<QuotaText left={left} />);
      const result = container.textContent;
      unmount();
      return result;
    };
    expect([99.9, 1, 0.4, 0, null].map(text)).toEqual([
      "99% left",
      "1% left",
      "<1% left",
      "Used up",
      "Unknown",
    ]);
  });

  it("fills the bar with what is left and leaves unknown without fill", () => {
    const { container, rerender } = render(<QuotaBar left={30} />);
    const fill = () => container.querySelector<HTMLElement>(".quota-fill");
    expect(fill()?.style.width).toBe("30%");
    rerender(<QuotaBar left={null} />);
    expect(fill()).toBeNull();
    expect(container.querySelector(".quota-unknown-bar")).not.toBeNull();
  });

  it("explains each state in words", () => {
    renderAll();
    expect(row("Personal").getByText("resets in 2 hr 14 min")).toBeDefined();
    expect(row("Study").getByText("Used up")).toBeDefined();
    expect(row("Main").getByText("not started")).toBeDefined();
    expect(row("Main").getAllByText("just now")).toBeDefined();
    expect(row("Claude Pro").getAllByText("stale, 3 hr ago")).toBeDefined();
    expect(row("After a reset").getAllByText("reset, waiting for sync")).toBeDefined();
    expect(row("Google").getAllByText("never synced")).toBeDefined();
    expect(row("Google").queryByText(/%/)).toBeNull();
    const manual = row("Gemini web, an account with a very long name to see how it wraps");
    expect(manual.getAllByText("Manual")).toBeDefined();
    expect(manual.getByText("resets in about 4 days")).toBeDefined();
  });

  it("puts what comes back soonest first", () => {
    const [first, second] = SAMPLE(NOW);
    if (first === undefined || second === undefined) throw new Error("two accounts expected");
    const used = (account: typeof first, hours: number) => ({
      ...account,
      summary: { ...account.summary, left: 0, resetsAt: NOW + hours * 3_600_000 },
    });
    render(
      <AccountTable
        accounts={[used(first, 5), used(second, 2)]}
        now={NOW}
        onOpen={() => undefined}
      />,
    );
    const names = screen.getAllByTitle("Used up, it cannot be used yet");
    expect(names.map(({ textContent }) => textContent)).toEqual([second.alias, first.alias]);
  });

  it("has an eye for each account and keeps equal limits in one column", () => {
    renderAll();
    const eyes = screen.getAllByRole("img").map((eye) => eye.getAttribute("aria-label"));
    expect(eyes).toEqual([
      ...Array.from({ length: 4 }, () => "Has quota left"),
      ...Array.from({ length: 2 }, () => "Running low"),
      "Used up, it cannot be used yet",
      ...Array.from({ length: 2 }, () => "Nobody knows what is left"),
    ]);
    // The moment, because a used up limit is about when it comes back.
    expect(row("Study").getByText(/^today \d/)).toBeDefined();
    const cells = (name: string) =>
      [...(screen.getByRole("button", { name }).closest("tr")?.cells ?? [])].map(
        ({ textContent }) => textContent,
      );
    expect(cells("University").slice(1, 3)).toEqual([
      "\u2013does not have this limit",
      "\u2013does not have this limit",
    ]);
    expect(cells("University")[3]).toContain("64% left");
  });

  it("has no detectable accessibility problems", async () => {
    const { container } = renderAll();
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});
