import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { initI18n } from "../i18n";
import { levelOf } from "../model";
import { QuotaBar, QuotaText } from "./quota";

beforeEach(() => initI18n("en"));
afterEach(cleanup);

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
});
