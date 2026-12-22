import { describe, expect, it } from "vitest";

import { SAMPLE } from "../dev/sample";
import type { AccountView } from "./generated/AccountView";
import { nextResets, usableNow } from "./model";

const NOW = Date.UTC(2026, 0, 1);

function account(id: string, left: number | null, resetIn: number | null): AccountView {
  const template = SAMPLE(NOW)[0]?.accounts[0];
  if (!template) throw new Error("the sample has an account");
  const reset = resetIn === null ? null : { at: NOW + resetIn, approximate: false };
  return {
    ...template,
    id,
    windows: [{ id: "w", name: { kind: "weekly" }, left, reset, notStarted: false, group: null }],
    summary: { left, window: "w", resetsAt: null, incomplete: false },
  };
}

const ids = (accounts: AccountView[]) => accounts.map(({ id }) => id);

describe("usableNow", () => {
  it("gives the first account of each provider and never compares providers", () => {
    const other = { ...account("c", 5, null), provider: "manual" };
    expect(ids(usableNow([account("a", 40, null), account("b", 90, null), other]))).toEqual([
      "a",
      "c",
    ]);
  });

  it("leaves out paused, used up and unknown accounts", () => {
    expect(usableNow([{ ...account("a", 40, null), paused: true }])).toEqual([]);
    expect(usableNow([account("a", 0, null)])).toEqual([]);
    expect(usableNow([account("a", null, null)])).toEqual([]);
  });
});

describe("nextResets", () => {
  it("sorts the resets that give something back", () => {
    const accounts = [
      account("late", 50, 2000),
      account("soon", 0, 1000),
      account("past", 50, -1),
      account("full", 100, 10),
      account("unknown", null, 10),
      account("no reset", 50, null),
    ];
    expect(nextResets(accounts, NOW).map(({ account: { id } }) => id)).toEqual(["soon", "late"]);
  });
});
