/** What the interface needs to know about one quota window. Times are Unix milliseconds. */
export interface QuotaView {
  id: string;
  name: WindowName;
  /** Percentage left. `null` means unknown and is never shown as a number. */
  left: number | null;
  /** `null` means that there is no known reset; `notStarted` explains the usual cause. */
  reset: { at: number; approximate: boolean } | null;
  notStarted: boolean;
}

export type WindowName =
  | { kind: "rolling"; minutes: number }
  | { kind: "weekly" }
  | { kind: "monthly" }
  | { kind: "other"; label: string };

export type Freshness = "fresh" | "stale" | "expired" | "never";
export type Source = "official" | "estimated" | "manual";

export interface AccountView {
  id: string;
  alias: string;
  windows: QuotaView[];
  freshness: Freshness;
  observedAt: number | null;
  source: Source;
}

export type Level = "ok" | "warn" | "critical" | "exhausted" | "unknown";

export function levelOf(left: number | null): Level {
  if (left === null) return "unknown";
  if (left <= 0) return "exhausted";
  if (left <= 10) return "critical";
  if (left <= 25) return "warn";
  return "ok";
}
