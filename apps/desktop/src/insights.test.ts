import { describe, expect, it } from "vitest";

import { SAMPLE } from "../dev/sample";
import type { LimitView } from "./generated/LimitView";
import type { SubscriptionView } from "./generated/SubscriptionView";
import {
  bucketsOf,
  withoutEmptyStart,
  calendar,
  formatMoney,
  nextRenewal,
  parsePrice,
  planUse,
  priceText,
  spendingOf,
} from "./insights";

const day = (text: string) => Date.parse(`${text}T12:00:00Z`);
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
const plan = (more: Partial<SubscriptionView>): SubscriptionView => ({
  plan: null,
  kind: "paid",
  priceMinor: null,
  currency: null,
  billing: "monthly",
  renewsOn: null,
  ...more,
});

describe("withoutEmptyStart", () => {
  it("drops the steps before the first value and keeps at least seven", () => {
    const buckets = (values: (number | null)[]) =>
      values.map((used, start) => ({ start, used, exhausted: 0 }));
    const none = Array.from({ length: 10 }, () => null);
    expect(withoutEmptyStart(buckets([...none, 5]))).toHaveLength(7);
    expect(withoutEmptyStart(buckets(none))).toHaveLength(7);
    expect(withoutEmptyStart(buckets([null, 5, ...none]))[0]?.start).toBe(1);
    expect(withoutEmptyStart(buckets([5, ...none]))).toHaveLength(11);
  });
});

describe("bucketsOf", () => {
  const days = [
    { day: "2026-11-30", used: 40, exhausted: 0 },
    { day: "2026-12-01", used: 100, exhausted: 2 },
    { day: "2026-12-06", used: null, exhausted: 0 },
    { day: "2026-12-07", used: 5, exhausted: 1 },
  ];
  const now = day("2026-12-08");

  it("keeps the days without data", () => {
    const buckets = bucketsOf(days, "day", now);
    expect(buckets).toHaveLength(30);
    expect(buckets.slice(-3).map(({ used }) => used)).toEqual([null, 5, null]);
    expect(iso(buckets.at(-1)?.start ?? 0)).toBe("2026-12-08");
  });

  it("joins weeks from Monday and months", () => {
    const [before, current] = bucketsOf(days, "week", now).slice(-2);
    expect(before).toMatchObject({ used: 100, exhausted: 2 });
    expect(iso(before?.start ?? 0)).toBe("2026-11-30");
    expect(current).toMatchObject({ used: 5, exhausted: 1 });
    const months = bucketsOf(days, "month", now);
    expect(months.map(({ start }) => iso(start)).slice(0, 2)).toEqual(["2026-01-01", "2026-02-01"]);
    expect(months.at(-1)).toMatchObject({ used: 100, exhausted: 3 });
  });
});

describe("nextRenewal", () => {
  const next = (renewsOn: string, billing: SubscriptionView["billing"], now: Date) => {
    const at = nextRenewal({ renewsOn, billing }, now.getTime());
    const date = new Date(at ?? 0);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  };

  it("follows the day of the month and survives short months", () => {
    const today = new Date(2026, 1, 10, 15);
    expect(next("2025-12-31", "monthly", today)).toEqual([2026, 2, 28]);
    expect(next("2025-12-10", "monthly", today)).toEqual([2026, 2, 10]);
    expect(next("2025-12-09", "monthly", today)).toEqual([2026, 3, 9]);
    expect(next("2027-05-01", "monthly", today)).toEqual([2027, 5, 1]);
    expect(next("2024-02-29", "yearly", today)).toEqual([2026, 2, 28]);
    expect(next("2024-01-05", "yearly", today)).toEqual([2027, 1, 5]);
    expect(nextRenewal(plan({}), today.getTime())).toBeNull();
  });
});

describe("calendar", () => {
  it("has known resets and renewals in order, and no reset that passed", () => {
    const now = Date.now();
    const accounts = SAMPLE(now);
    const first = accounts[0]?.id ?? "";
    const tomorrow = new Date(now + 24 * 3_600_000);
    const text = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
    const days = calendar(accounts, new Map([[first, plan({ renewsOn: text })]]), now);
    const events = days.flatMap(([, list]) => list);
    expect(events.filter(({ quota }) => quota === null)).toHaveLength(1);
    expect(events.length).toBeGreaterThan(3);
    const times = events.map(({ at }) => at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(days.every(([start]) => new Date(start).getHours() === 0)).toBe(true);
  });
});

describe("money", () => {
  it("never adds two currencies", () => {
    const spending = spendingOf([
      plan({ priceMinor: 2000, currency: "USD" }),
      plan({ priceMinor: 12_000, currency: "USD", billing: "yearly" }),
      plan({ priceMinor: 500, currency: "EUR" }),
      plan({}),
    ]);
    expect(spending).toEqual([
      { currency: "USD", yearly: 36_000, monthly: 3000 },
      { currency: "EUR", yearly: 6000, monthly: 500 },
    ]);
  });

  it("reads and writes prices with the decimals of each currency", () => {
    expect(parsePrice("19,99", "USD")).toBe(1999);
    expect(parsePrice("20", "USD")).toBe(2000);
    expect(parsePrice("0.5", "USD")).toBe(50);
    expect(parsePrice("300", "JPY")).toBe(300);
    for (const [text, currency] of [
      ["1.5", "JPY"],
      ["1.999", "USD"],
      ["-1", "USD"],
      ["1e3", "USD"],
      ["20", "US"],
      ["", "USD"],
    ] as const)
      expect(parsePrice(text, currency)).toBeUndefined();
    expect(priceText(1999, "USD")).toBe("19.99");
    expect(formatMoney(300, "JPY", "en")).toBe("¥300");
  });
});

it("measures a plan with its longest limit", () => {
  const limit = (name: LimitView["name"], peak: number | null): LimitView => ({
    account: "a",
    window: name.kind,
    name,
    group: null,
    peak,
    exhausted: 0,
    projection: { kind: "unknown" },
  });
  const hours = limit({ kind: "rolling", minutes: 300 }, 100);
  expect(planUse([hours, limit({ kind: "weekly" }, 30)])?.peak).toBe(30);
  expect(planUse([hours, limit({ kind: "weekly" }, null)])?.peak).toBe(100);
  expect(planUse([])).toBeUndefined();
});
