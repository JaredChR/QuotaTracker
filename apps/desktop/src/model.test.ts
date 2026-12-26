import { expect, it } from "vitest";

import { statusOf } from "./model";

it("never puts an unknown value with the available ones", () => {
  expect([100, 25, 10, 0, null].map(statusOf)).toEqual([
    "available",
    "low",
    "low",
    "exhausted",
    "unknown",
  ]);
});
