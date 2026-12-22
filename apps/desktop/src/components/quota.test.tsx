import { cleanup, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SAMPLE } from "../../dev/sample";
import { initI18n } from "../i18n";
import { levelOf } from "../model";
import { ProviderGroup, QuotaBar, QuotaText } from "./quota";

const NOW = new Date(2026, 11, 21, 12, 0).getTime();

beforeEach(() => initI18n("en"));
afterEach(cleanup);

const renderAll = () =>
  render(
    <main>
      {SAMPLE(NOW).map((group) => (
        <ProviderGroup key={group.name} {...group} now={NOW} />
      ))}
    </main>,
  );
const row = (name: string) => within(screen.getByRole("article", { name }));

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

  it("fills the bar with the used share and leaves unknown without fill", () => {
    const { container, rerender } = render(<QuotaBar left={30} />);
    const fill = () => container.querySelector<HTMLElement>(".quota-fill");
    expect(fill()?.style.width).toBe("70%");
    rerender(<QuotaBar left={null} />);
    expect(fill()).toBeNull();
    expect(container.querySelector(".quota-unknown-bar")).not.toBeNull();
  });

  it("explains each state in words", () => {
    renderAll();
    expect(row("Personal").getByText("resets in 2 hr 14 min")).toBeDefined();
    expect(row("Study").getByText("Used up")).toBeDefined();
    expect(row("Main").getByText("starts with next use")).toBeDefined();
    expect(row("Main").getByText("just now")).toBeDefined();
    expect(row("Claude Pro").getByText("stale, 3 hr ago")).toBeDefined();
    expect(row("After a reset").getAllByText("reset, waiting for sync")).toHaveLength(2);
    expect(row("Antigravity").getByText("never synced")).toBeDefined();
    expect(row("Antigravity").queryByText(/%/)).toBeNull();
    const manual = row("Gemini web, an account with a very long name to see how it wraps");
    expect(manual.getByText("Manual")).toBeDefined();
    expect(manual.getByText("resets in about 4 days")).toBeDefined();
  });

  it("has no detectable accessibility problems", async () => {
    const { container } = renderAll();
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});
