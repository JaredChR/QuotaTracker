import type { AccountView } from "./generated/AccountView";
import type { DayView } from "./generated/DayView";
import type { LimitView } from "./generated/LimitView";
import type { QuotaView } from "./generated/QuotaView";
import type { SubscriptionView } from "./generated/SubscriptionView";

const DAY = 24 * 60 * 60_000;

export type Step = "day" | "week" | "month";
const COLUMNS: Record<Step, number> = { day: 30, week: 12, month: 12 };

export interface Bucket {
  /** Its first local day, written as midnight in UTC so that a clock change cannot move it. */
  start: number;
  /** Highest percentage used. `null` when there is no data, which is not the same as no use. */
  used: number | null;
  exhausted: number;
}

function today(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export const isToday = (start: number, step: Step, now: number): boolean =>
  step === "day" && start === today(now);

/** The first day of the step that has this day. Weeks start on Monday. */
function startOf(day: number, step: Step): number {
  const date = new Date(day);
  if (step === "month") return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  return step === "week" ? day - ((date.getUTCDay() + 6) % 7) * DAY : day;
}

/** Joins days in equal steps that end today, with the empty ones too. */
export function bucketsOf(days: DayView[], step: Step, now: number): Bucket[] {
  const buckets = new Map<number, Bucket>();
  let start = startOf(today(now), step);
  for (let i = 0; i < COLUMNS[step]; i++) {
    buckets.set(start, { start, used: null, exhausted: 0 });
    start = startOf(start - DAY, step);
  }
  for (const { day, used, exhausted } of days) {
    const bucket = buckets.get(startOf(Date.parse(day), step));
    if (bucket === undefined) continue;
    if (used !== null) bucket.used = Math.max(bucket.used ?? 0, used);
    bucket.exhausted += exhausted;
  }
  return [...buckets.values()].reverse();
}

/** Leaves out the steps before the first value, but keeps enough of them for a chart. */
export function withoutEmptyStart(buckets: Bucket[]): Bucket[] {
  const first = buckets.findIndex(({ used }) => used !== null);
  return buckets.slice(Math.max(0, Math.min(first < 0 ? Infinity : first, buckets.length - 7)));
}

/** The next day of a renewal, from today on. A day 31 becomes the last one of a shorter month. */
export function nextRenewal(
  { renewsOn, billing }: Pick<SubscriptionView, "renewsOn" | "billing">,
  now: number,
): number | null {
  const [year, month, day] = (renewsOn ?? "").split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  const today = new Date(now).setHours(0, 0, 0, 0);
  const months = billing === "yearly" ? 12 : 1;
  const on = (steps: number) => {
    const target = month - 1 + steps * months;
    const last = new Date(year, target + 1, 0).getDate();
    return new Date(year, target, Math.min(day, last)).getTime();
  };
  const first = new Date(now);
  const passed = (first.getFullYear() - year) * 12 + first.getMonth() - (month - 1);
  let steps = Math.max(0, Math.floor(passed / months));
  while (on(steps) < today) steps++;
  return on(steps);
}

export interface Event {
  at: number;
  account: AccountView;
  /** `null` for a renewal. */
  quota: QuotaView | null;
}

/** Known resets and renewals of the next month, by local day. Later resets are not predicted. */
export function calendar(
  accounts: AccountView[],
  plans: Map<string, SubscriptionView>,
  now: number,
): [number, Event[]][] {
  const events: Event[] = accounts.flatMap((account) => {
    const plan = plans.get(account.id);
    const renewal = plan === undefined ? null : nextRenewal(plan, now);
    return [
      ...account.windows.flatMap((quota) =>
        quota.reset !== null && quota.reset.at > now
          ? [{ at: quota.reset.at, account, quota }]
          : [],
      ),
      ...(renewal === null ? [] : [{ at: renewal, account, quota: null }]),
    ];
  });
  const days = new Map<number, Event[]>();
  for (const event of events.sort((a, b) => a.at - b.at)) {
    if (event.at > now + 31 * DAY) continue;
    const day = new Date(event.at).setHours(0, 0, 0, 0);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return [...days];
}

export interface Spending {
  currency: string;
  /** In the smallest unit of the currency. */
  monthly: number;
  yearly: number;
}

/** What every plan costs together. Currencies are never added to each other. */
export function spendingOf(plans: SubscriptionView[]): Spending[] {
  const totals = new Map<string, number>();
  for (const { priceMinor, currency, billing } of plans) {
    if (priceMinor === null || currency === null) continue;
    const yearly = billing === "yearly" ? priceMinor : priceMinor * 12;
    totals.set(currency, (totals.get(currency) ?? 0) + yearly);
  }
  return [...totals].map(([currency, yearly]) => ({ currency, yearly, monthly: yearly / 12 }));
}

/** Highest use of the longest limit of an account, which says how much of the plan is really used. */
export function planUse(limits: LimitView[]): LimitView | undefined {
  const length = ({ name }: LimitView) => {
    if (name.kind === "monthly") return 43_200;
    if (name.kind === "weekly") return 10_080;
    return name.kind === "rolling" ? name.minutes : 0;
  };
  return limits
    .filter(({ peak }) => peak !== null)
    .sort((a, b) => length(b) - length(a) || (b.peak ?? 0) - (a.peak ?? 0))[0];
}

const digitsOf = (currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

export function formatMoney(minor: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(
    minor / 10 ** digitsOf(currency),
  );
}

/** The text of a price field. */
export const priceText = (minor: number, currency: string): string =>
  (minor / 10 ** digitsOf(currency)).toFixed(digitsOf(currency));

/** A typed price in the smallest unit. `undefined` when it is not a price of that currency. */
export function parsePrice(text: string, currency: string): number | undefined {
  const match = /^(\d{1,9})(?:[.,](\d+))?$/.exec(text.trim());
  if (match === null || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const digits = digitsOf(currency);
  const decimals = match[2] ?? "";
  if (decimals.length > digits) return undefined;
  return Number(`${match[1] ?? ""}${decimals.padEnd(digits, "0")}`);
}
