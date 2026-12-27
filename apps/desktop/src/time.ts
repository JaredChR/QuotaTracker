import { useEffect, useState } from "react";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** At most two units, such as "2 h 14 min". Never shorter than one minute. */
export function formatDuration(milliseconds: number, locale: string): string {
  const unit = (value: number, name: "day" | "hour" | "minute") =>
    new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "short" }).format(
      value,
    );
  const total = Math.max(milliseconds, MINUTE);
  const days = Math.floor(total / DAY);
  const hours = Math.floor((total % DAY) / HOUR);
  const minutes = Math.floor((total % HOUR) / MINUTE);
  if (days >= 3) return unit(days, "day");
  const parts = days > 0 ? [unit(days, "day")] : [];
  if (hours > 0) parts.push(unit(hours, "hour"));
  if (days === 0 && minutes > 0) parts.push(unit(minutes, "minute"));
  return parts.join(" ");
}

/** Local days from now, 0 for today. */
export function daysUntil(at: number, now: number): number {
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  // Rounded, because a day with a clock change does not have 24 hours.
  return Math.round((midnight(at) - midnight(now)) / DAY);
}

/** Yesterday, today or tomorrow. */
export const nearDay = (days: number, locale: string): string =>
  new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day");

/** Local time with the day in words when it is near, such as "today 15:30". The short form fits in a table. */
export function formatMoment(at: number, now: number, locale: string, short = false): string {
  const days = daysUntil(at, now);
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(at);
  if (Math.abs(days) <= 1) return `${nearDay(days, locale)} ${time}`;
  const near = days > 0 && days < 7;
  const day = new Intl.DateTimeFormat(
    locale,
    near ? { weekday: short ? "short" : "long" } : { day: "numeric", month: "short" },
  ).format(at);
  return short && !near ? day : `${day} ${time}`;
}

/** A moment that is only an estimate: to the half hour when it is near, and otherwise only its day. */
export function formatEstimate(at: number, now: number, locale: string): string {
  const half = 30 * MINUTE;
  const near = Math.round(at / half) * half;
  const days = daysUntil(near, now);
  if (days <= 1) return formatMoment(near, now, locale);
  const day: Intl.DateTimeFormatOptions =
    days < 7 ? { weekday: "long" } : { day: "numeric", month: "long" };
  return new Intl.DateTimeFormat(locale, day).format(near);
}

/** Two estimates in order. The second one does not repeat the day. */
export function formatEstimates(
  from: number,
  to: number,
  now: number,
  locale: string,
): [string, string] {
  const [first, last] = [from, to].map((at) => formatEstimate(at, now, locale));
  const day = daysUntil(from, now);
  if (first === undefined || last === undefined) return ["", ""];
  if (first === last || day > 1 || daysUntil(to, now) !== day) return [first, last];
  return [first, last.replace(`${nearDay(day, locale)} `, "")];
}

/** Whether hours go from 0 to 23. */
export const uses24Hours = (locale: string): boolean =>
  new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle === "h23";

/** A time of the day, in minutes from midnight. With `short`, a whole hour. */
export function formatClock(minute: number, locale: string, short = false): string {
  const long = uses24Hours(locale);
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    hour: long ? "2-digit" : "numeric",
    ...((long || !short) && { minute: "2-digit" }),
  }).format(minute * MINUTE);
}

/** The words for the two halves of the day, such as "a. m." and "p. m.". */
export const halvesOfDay = (locale: string): string[] =>
  [0, 12 * HOUR].map(
    (at) =>
      new Intl.DateTimeFormat(locale, { timeZone: "UTC", hour: "numeric", hourCycle: "h12" })
        .formatToParts(at)
        .find(({ type }) => type === "dayPeriod")?.value ?? "",
  );

/** The form that `<input type="datetime-local">` uses, in local time. */
export function toLocalInput(at: number): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, "0");
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join("-");
  return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The current time, refreshed when each minute starts. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setTimeout(
      () => {
        setNow(Date.now());
      },
      MINUTE - (Date.now() % MINUTE) + 50,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [now]);
  return now;
}
