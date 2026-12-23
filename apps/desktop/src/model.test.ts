import { describe, expect, it } from "vitest";

import { SAMPLE } from "../dev/sample";
import type { AccountView } from "./generated/AccountView";
import type { WindowName } from "./generated/WindowName";
import { limitColumns, statusOf } from "./model";

function account(id: string, names: WindowName[]): AccountView {
  const template = SAMPLE(0)[0];
  if (!template) throw new Error("the sample has an account");
  const windows = names.map((name, index) => ({
    id: `${id}${String(index)}`,
    name,
    left: 50,
    reset: null,
    notStarted: false,
    group: null,
  }));
  return { ...template, id, windows };
}

describe("limitColumns", () => {
  it("puts equal limits in the same column, shortest first", () => {
    const accounts = [
      account("a", [{ kind: "monthly" }, { kind: "rolling", minutes: 300 }]),
      account("b", [{ kind: "rolling", minutes: 300 }]),
    ];
    const columns = limitColumns(accounts);
    expect(columns.map(({ kind, minutes }) => [kind, minutes])).toEqual([
      ["rolling", 300],
      ["monthly", 0],
    ]);
    expect(columns.map(({ of }) => accounts.map((a) => of(a).map(({ id }) => id)))).toEqual([
      [["a1"], ["b0"]],
      [["a0"], []],
    ]);
  });

  it("does not name one length when they are different", () => {
    const names: WindowName[] = [
      { kind: "rolling", minutes: 300 },
      { kind: "rolling", minutes: 60 },
    ];
    expect(limitColumns([account("a", names)]).map(({ minutes }) => minutes)).toEqual([undefined]);
  });
});

it("never puts an unknown value with the available ones", () => {
  expect([100, 25, 10, 0, null].map(statusOf)).toEqual([
    "available",
    "low",
    "low",
    "exhausted",
    "unknown",
  ]);
});
