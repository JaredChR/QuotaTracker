import { describe, expect, it } from "vitest";

import { isComparisonCode, normalizePhoneStatus, PHONE_OFF } from "./phone";

describe("phone status", () => {
  it("starts off and ignores answers that are not a status", () => {
    expect(PHONE_OFF).toEqual({
      enabled: false,
      pending: null,
      connected: false,
      shareNames: false,
    });
    for (const broken of [
      undefined,
      null,
      "off",
      { enabled: true },
      { enabled: false, pending: 8, connected: false, shareNames: false },
      { enabled: false, pending: null, connected: "yes", shareNames: false },
      { enabled: true, pending: null, connected: false },
      { enabled: true, pending: null, connected: false, shareNames: "yes" },
    ]) {
      expect(normalizePhoneStatus(broken)).toEqual(PHONE_OFF);
    }
    expect(
      normalizePhoneStatus({
        enabled: true,
        pending: "48291357",
        connected: false,
        shareNames: false,
      }),
    ).toEqual({
      enabled: true,
      pending: "48291357",
      connected: false,
      shareNames: false,
    });
    expect(
      normalizePhoneStatus({
        enabled: true,
        pending: null,
        connected: true,
        shareNames: true,
      }),
    ).toEqual({
      enabled: true,
      pending: null,
      connected: true,
      shareNames: true,
    });
  });

  it("only accepts an eight-digit comparison code", () => {
    expect(
      ["48291357", "1234567", "123456789", "4829 1357", "abcdefgh", null].map(isComparisonCode),
    ).toEqual([true, false, false, false, false, false]);
  });
});
