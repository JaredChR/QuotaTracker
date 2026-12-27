import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatClock, halvesOfDay, toLocalInput, uses24Hours } from "../time";
import { Button, FIELD } from "./ui";

const DAY = 86_400_000;
const two = (value: number) => String(value).padStart(2, "0");
/** How a time is kept. What the user sees comes from `formatClock`. */
const timeText = (minute: number) => `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
const minuteOf = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));

/** Days are written as in `<input type="date">`, and counted in UTC so that a clock change cannot move them. */
const toDay = (at: number) => new Date(at).toISOString().slice(0, 10);
const atOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The same day some months later, or the last one of a shorter month. */
function addMonths(day: string, months: number): string {
  const date = new Date(atOf(day));
  const target = date.getUTCMonth() + months;
  const last = new Date(Date.UTC(date.getUTCFullYear(), target + 1, 0)).getUTCDate();
  return toDay(Date.UTC(date.getUTCFullYear(), target, Math.min(date.getUTCDate(), last)));
}

/** A button with the value, and what opens from it. Closing it keeps what was chosen, except with Esc. */
function Shell({
  label,
  hideLabel = false,
  text,
  empty = false,
  icon,
  size,
  children,
  onOpen,
  onClose,
}: {
  label: string;
  /** The page already shows what it is about in another way. */
  hideLabel?: boolean;
  text: string;
  /** The text is only an invitation. */
  empty?: boolean;
  icon: ReactNode;
  size: string;
  children: (close: () => void) => ReactNode;
  onOpen: () => void;
  onClose: (keep: boolean) => void;
}) {
  const id = useId();
  const cancelled = useRef(false);
  const [open, setOpen] = useState(false);
  const close = () => document.getElementById(`${id}-box`)?.hidePopover();
  useEffect(() => {
    const box = document.getElementById(`${id}-box`);
    if (!open || box === null) return;
    box.querySelector<HTMLElement>("[data-start]")?.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") cancelled.current = true;
      // Enter on an hour would send the form around it.
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        box.hidePopover();
      }
    };
    const onResize = () => {
      // The clock columns get shorter when they move below the calendar.
      for (const selected of box.querySelectorAll(":checked"))
        selected.scrollIntoView({ block: "nearest" });
    };
    box.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      box.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [open, id]);
  return (
    <>
      <span id={`${id}-label`} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </span>
      <button
        type="button"
        popoverTarget={`${id}-box`}
        aria-haspopup="dialog"
        aria-labelledby={`${id}-label ${id}-value`}
        className={`${FIELD} ${size} inline-flex cursor-pointer items-center justify-between gap-3 bg-card! hover:border-text`}
      >
        <span id={`${id}-value`} className={`whitespace-nowrap ${empty ? "text-muted" : ""}`}>
          {text}
        </span>
        {icon}
      </button>
      <div
        id={`${id}-box`}
        popover="auto"
        role={open ? "dialog" : undefined}
        aria-labelledby={open ? `${id}-label` : undefined}
        data-picker-open={open ? "" : undefined}
        className="picker"
        onToggle={(event) => {
          if (event.target !== event.currentTarget) return;
          const now = event.newState === "open";
          setOpen(now);
          if (now) {
            cancelled.current = false;
            onOpen();
          } else onClose(!cancelled.current);
        }}
      >
        {open && children(close)}
      </div>
    </>
  );
}

const numbers = (count: number) => Array.from({ length: count }, (_, number) => two(number));
const HOURS = numbers(24);
const MINUTES = numbers(60);
const HALF = ["12", ...Array.from({ length: 11 }, (_, i) => String(i + 1))];

/** Hours, minutes or halves of the day. The arrows move, and two digits go straight to a number. */
function Column({
  label,
  items,
  value,
  first = false,
  onChange,
}: {
  label: string;
  items: readonly string[];
  /** The position of the chosen one. */
  value: number;
  /** It gets the focus when the picker opens. */
  first?: boolean;
  onChange: (value: number) => void;
}) {
  const name = useId();
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  useEffect(() => {
    list.current?.querySelector(":checked")?.scrollIntoView({ block: "center" });
  }, [value]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (!/^\d$/.test(event.key)) return;
    const recent = event.timeStamp - typed.current.at < 1_000 ? typed.current.text : "";
    const find = (text: string) => items.findIndex((item) => Number(item) === Number(text));
    const joined = find(recent + event.key);
    const next = joined < 0 ? find(event.key) : joined;
    typed.current = { text: event.key, at: event.timeStamp };
    if (next >= 0) onChange(next);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${name}-label`} className="text-center text-xs text-muted">
        {label}
      </span>
      <div
        ref={list}
        role="radiogroup"
        aria-labelledby={`${name}-label`}
        className="relative max-h-54 w-14 overflow-y-auto max-sm:w-11 rounded-md border border-line p-1 [scrollbar-width:none]"
      >
        {items.map((item, number) => (
          <label
            key={item}
            className="relative flex h-8 cursor-pointer items-center justify-center rounded-sm hover:bg-raised has-checked:bg-accent has-checked:font-semibold has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name={name}
              className="absolute inset-0 cursor-pointer appearance-none outline-none"
              data-start={first && number === value ? "" : undefined}
              checked={number === value}
              onKeyDown={onKeyDown}
              onChange={() => {
                onChange(number);
              }}
            />
            {item}
          </label>
        ))}
      </div>
    </div>
  );
}

function Time({
  minute,
  first = false,
  onChange,
}: {
  minute: number;
  first?: boolean;
  onChange: (minute: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const hour = Math.floor(minute / 60);
  const long = uses24Hours(i18n.language);
  const afternoon = hour >= 12 ? 12 : 0;
  return (
    <div className="flex gap-2 max-sm:gap-1">
      <Column
        label={t("picker.hour")}
        items={long ? HOURS : HALF}
        value={long ? hour : hour % 12}
        first={first}
        onChange={(next) => {
          onChange((long ? next : next + afternoon) * 60 + (minute % 60));
        }}
      />
      <Column
        label={t("picker.minute")}
        items={MINUTES}
        value={minute % 60}
        onChange={(next) => {
          onChange(hour * 60 + next);
        }}
      />
      {!long && (
        <Column
          label={t("picker.half")}
          items={halvesOfDay(i18n.language)}
          value={afternoon / 12}
          onChange={(next) => {
            onChange((minute % 720) + next * 720);
          }}
        />
      )}
    </div>
  );
}

/** A time of the day, in minutes from midnight. */
export function TimePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (minute: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(value);
  return (
    <Shell
      label={label}
      text={formatClock(value, i18n.language)}
      icon={<Clock aria-hidden="true" size={15} className="text-muted" />}
      size="w-32!"
      onOpen={() => {
        setDraft(value);
      }}
      onClose={(keep) => {
        if (keep && draft !== value) onChange(draft);
      }}
    >
      {(close) => (
        <div className="flex flex-col gap-3">
          <Time minute={draft} first onChange={setDraft} />
          <Button look="primary" onClick={close}>
            {t("picker.done")}
          </Button>
        </div>
      )}
    </Shell>
  );
}

/** A day as `2026-12-28`, or with its time as `2026-12-28T16:05`. Empty for none. */
export function DatePicker({
  label,
  hideLabel = false,
  value,
  time = false,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  time?: boolean;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(value);
  const [now, setNow] = useState("");
  const [day, clock] = [draft.slice(0, 10), draft.slice(11)];
  const minute = minuteOf(clock === "" ? `${now.slice(11, 13)}:00` : clock);
  const choose = (nextDay: string, nextMinute: number) => {
    setDraft(time ? `${nextDay}T${timeText(nextMinute)}` : nextDay);
  };
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <Shell
      label={label}
      hideLabel={hideLabel}
      text={
        value === ""
          ? t("picker.empty")
          : [
              date.format(atOf(value.slice(0, 10))),
              ...(value.length > 10 ? [formatClock(minuteOf(value.slice(11)), i18n.language)] : []),
            ].join(", ")
      }
      empty={value === ""}
      icon={<CalendarDays aria-hidden="true" size={15} className="shrink-0 text-muted" />}
      size={hideLabel ? "w-full!" : ""}
      onOpen={() => {
        setNow(toLocalInput(Date.now()));
        setDraft(value);
      }}
      onClose={(keep) => {
        if (keep && draft !== value) onChange(draft);
      }}
    >
      {(close) =>
        now !== "" && (
          <div className="flex flex-col gap-3">
            <div className={`flex gap-4 max-sm:gap-2.5 ${time ? "date-time" : ""}`}>
              <Calendar
                day={day}
                today={now.slice(0, 10)}
                onChoose={(next) => {
                  choose(next, minute);
                  if (time) return;
                  onChange(next);
                  close();
                }}
              />
              {time && (
                <Time
                  minute={minute}
                  onChange={(next) => {
                    choose(day === "" ? now.slice(0, 10) : day, next);
                  }}
                />
              )}
            </div>
            <div className="flex justify-end gap-2">
              {draft !== "" && (
                <Button
                  look="plain"
                  className="mr-auto -ml-1 text-muted"
                  onClick={() => {
                    setDraft("");
                    onChange("");
                    close();
                  }}
                >
                  {t("picker.clear")}
                </Button>
              )}
              {time && (
                <Button look="primary" onClick={close}>
                  {t("picker.done")}
                </Button>
              )}
            </div>
          </div>
        )
      }
    </Shell>
  );
}

const MOVES: Record<string, (day: string) => string> = {
  ArrowLeft: (day) => toDay(atOf(day) - DAY),
  ArrowRight: (day) => toDay(atOf(day) + DAY),
  ArrowUp: (day) => toDay(atOf(day) - 7 * DAY),
  ArrowDown: (day) => toDay(atOf(day) + 7 * DAY),
  Home: (day) => toDay(mondayOf(atOf(day))),
  End: (day) => toDay(mondayOf(atOf(day)) + 6 * DAY),
  PageUp: (day) => addMonths(day, -1),
  PageDown: (day) => addMonths(day, 1),
};
const mondayOf = (at: number) => at - ((new Date(at).getUTCDay() + 6) % 7) * DAY;

/** One month. The arrows move by days and weeks, Page Up and Page Down by months. */
function Calendar({
  day,
  today,
  onChoose,
}: {
  /** The chosen one, or an empty text. */
  day: string;
  today: string;
  onChoose: (day: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const grid = useRef<HTMLTableElement>(null);
  const moved = useRef(false);
  /** The day that Tab reaches, which decides the month in sight. */
  const [cursor, setCursor] = useState(day === "" ? today : day);
  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus();
    moved.current = false;
  }, [cursor]);
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(i18n.language, { timeZone: "UTC", ...options });
  const full = format({ dateStyle: "full" });
  const weekday = format({ weekday: "long" });
  const initial = format({ weekday: "narrow" });
  const month = cursor.slice(0, 7);
  const start = mondayOf(atOf(`${month}-01`));
  const days = (week: number) => [0, 1, 2, 3, 4, 5, 6].map((i) => start + (week * 7 + i) * DAY);
  const turn = (months: number, name: string, icon: ReactNode) => (
    <Button
      look="plain"
      className="w-9 px-0!"
      aria-label={name}
      title={name}
      onClick={() => {
        setCursor(addMonths(cursor, months));
      }}
    >
      {icon}
    </Button>
  );
  return (
    <div>
      <div className="flex items-center justify-between">
        {turn(-1, t("picker.before"), <ChevronLeft aria-hidden="true" size={16} />)}
        <p id={id} aria-live="polite" className="font-semibold first-letter:uppercase">
          {format({ month: "long", year: "numeric" }).format(atOf(cursor))}
        </p>
        {turn(1, t("picker.after"), <ChevronRight aria-hidden="true" size={16} />)}
      </div>
      <table ref={grid} role="grid" aria-labelledby={id} className="mt-1">
        <thead>
          <tr>
            {days(0).map((at) => (
              <th
                key={at}
                scope="col"
                abbr={weekday.format(at)}
                className="h-7 w-9 text-xs max-sm:w-8 font-normal text-muted"
              >
                {initial.format(at)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[0, 1, 2, 3, 4, 5].map((week) => (
            <tr key={week}>
              {days(week).map((at) => {
                const own = toDay(at);
                const look =
                  own === day
                    ? "bg-accent font-semibold text-on-accent"
                    : `hover:bg-raised ${own.startsWith(month) ? "" : "text-muted"} ${own === today ? "border border-line-strong font-semibold" : ""}`;
                return (
                  <td key={own} role="gridcell" aria-selected={own === day} className="p-0">
                    <button
                      type="button"
                      tabIndex={own === cursor ? 0 : -1}
                      data-start={own === cursor ? "" : undefined}
                      aria-label={full.format(at)}
                      aria-current={own === today ? "date" : undefined}
                      className={`grid h-8 w-9 max-sm:w-8 cursor-pointer place-items-center rounded-md ${look}`}
                      onClick={() => {
                        setCursor(own);
                        onChoose(own);
                      }}
                      onKeyDown={(event) => {
                        const move = MOVES[event.key];
                        if (move === undefined) return;
                        event.preventDefault();
                        moved.current = true;
                        setCursor(move(own));
                      }}
                    >
                      {Number(own.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
