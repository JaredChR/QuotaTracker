// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { formatClock, formatDuration, formatEstimates, formatMoment, uses24Hours } from "./time";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("durations", () => {
  it("use at most two units", () => {
    const format = (ms: number) => formatDuration(ms, "es").replaceAll("\u00a0", " ");
    expect(
      [0, 59_999, 38 * MINUTE, 2 * HOUR, 2 * HOUR + 14 * MINUTE, DAY + 5 * HOUR, 3.9 * DAY].map(
        format,
      ),
    ).toEqual(["1 min", "1 min", "38 min", "2 h", "2 h 14 min", "1 d 5 h", "3 d"]);
  });
});

// The clock changes on 2026-11-01 in New York and on 2026-10-25 in Madrid; Lima has no change.
describe.each([
  ["America/New_York", Date.UTC(2026, 9, 31, 16), Date.UTC(2026, 10, 1, 17)],
  ["Europe/Madrid", Date.UTC(2026, 9, 24, 10), Date.UTC(2026, 9, 25, 11)],
  ["America/Lima", Date.UTC(2026, 9, 31, 17), Date.UTC(2026, 10, 1, 17)],
])("moments in %s", (zone, noonBefore, noonAfter) => {
  beforeAll(() => vi.stubEnv("TZ", zone));
  afterAll(() => vi.unstubAllEnvs());

  it("name near days and keep the local hour over a clock change", () => {
    const format = (at: number) => formatMoment(at, noonBefore, "es");
    expect(format(noonBefore + 3.5 * HOUR)).toBe("hoy 15:30");
    expect(format(noonAfter)).toBe("mañana 12:00");
    // Three hours later, but already another day.
    const late = noonBefore + 10 * HOUR;
    expect(formatMoment(late + 2.5 * HOUR, late, "es")).toBe("mañana 0:30");
    expect(format(noonBefore - DAY)).toBe("ayer 12:00");
    expect(format(noonAfter + 2 * DAY)).toMatch(/^(martes|miércoles) 12:00$/);
    expect(format(noonAfter + 20 * DAY)).toMatch(/^\d+ nov 12:00$/);
  });
});

describe("the clock", () => {
  it("reuses the formatters across the 24 columns and repeated durations", () => {
    const dates = vi.spyOn(Intl, "DateTimeFormat");
    const numbers = vi.spyOn(Intl, "NumberFormat");
    try {
      for (let hour = 1; hour <= 24; hour++) {
        formatClock(hour * 60, "es-u-hc-h12", true);
        formatDuration(hour * HOUR, "es-u-hc-h12");
      }
      expect(dates.mock.calls.length).toBeLessThanOrEqual(3);
      expect(numbers.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      dates.mockRestore();
      numbers.mockRestore();
    }
  });

  it("follows the language until the user chooses", () => {
    expect(["es", "en", "es-u-hc-h12", "en-u-hc-h23"].map(uses24Hours)).toEqual([
      true,
      false,
      false,
      true,
    ]);
    const evening = (locale: string) => formatClock(20 * 60 + 5, locale).replace(/\s/g, " ");
    expect(evening("es")).toBe("20:05");
    expect(evening("es-u-hc-h12")).toBe("8:05 p. m.");
    expect(evening("en-u-hc-h23")).toBe("20:05");
    expect(formatClock(0, "en-u-hc-h23")).toBe("00:00");
    expect(formatClock(0, "en", true)).toMatch(/^12\sAM$/);
  });
});

describe("an estimate", () => {
  it("keeps a near estimate in the future and on the right day", () => {
    const now = new Date(2026, 11, 21, 15, 10).getTime();
    expect(formatEstimates(now + 2 * MINUTE, now + 3 * MINUTE, now, "es")).toEqual([
      "hoy 15:15",
      "hoy 15:15",
    ]);
    const late = new Date(2026, 11, 21, 23, 50).getTime();
    expect(formatEstimates(late + 2 * MINUTE, late + 20 * MINUTE, late, "es")).toEqual([
      "hoy 23:55",
      "mañana 0:00",
    ]);
  });

  it("is never more exact than it can be", () => {
    // Here, because the tests above change the time zone.
    const now = new Date(2026, 11, 21, 12, 0).getTime();
    const range = (from: number, to: number) =>
      formatEstimates(now + from * HOUR, now + to * HOUR, now, "es");
    expect(range(2.9, 5.1)).toEqual(["hoy 15:00", "17:00"]);
    expect(range(11, 13)).toEqual(["hoy 23:00", "mañana 1:00"]);
    expect(range(50, 55)).toEqual(["miércoles", "miércoles"]);
    expect(range(50, 20 * 24)).toEqual(["miércoles", "10 de enero"]);
  });
});
