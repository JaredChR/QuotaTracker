import { ChevronRight, CircleAlert, CircleCheck, RefreshCw, TriangleAlert } from "lucide-react";
import type { ComponentProps, FocusEvent, KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useState } from "react";

interface ButtonProps extends ComponentProps<"button"> {
  /** The main action of the page, or one without a frame for actions that repeat. */
  look?: "primary" | "plain" | undefined;
}

const LOOKS = {
  primary: "border-transparent bg-accent text-on-accent hover:bg-accent-strong",
  plain: "border-transparent hover:bg-raised",
  default: "border-line bg-card hover:border-line-strong",
};

export function Button({ look, className = "", children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-1 font-medium disabled:cursor-default disabled:border-line disabled:bg-transparent disabled:text-muted ${LOOKS[look ?? "default"]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Buttons and the message about them, on one centre line. */
export function ActionRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3 empty:hidden">{children}</div>;
}

const SHORT = 6_000;

/** What goes before the text of a `Status`. */
const SIGNS = {
  busy: <RefreshCw aria-hidden="true" size={14} className="shrink-0 motion-safe:animate-spin" />,
  good: <CircleCheck aria-hidden="true" size={15} className="shrink-0 text-ok" />,
  bad: <TriangleAlert aria-hidden="true" size={15} className="shrink-0 text-warn" />,
};

/**
 * How an action ended, inside the `ActionRow` of its button. It leaves by itself, unless it has to stay.
 * It goes on the side where the button does not have to move.
 */
export function Status({
  text,
  look,
  stays = false,
  fallback = "",
}: {
  text: string;
  look?: keyof typeof SIGNS;
  stays?: boolean;
  /** Persistent information to restore when a temporary message expires. */
  fallback?: string;
}) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (stays || !text) return;
    const timer = setTimeout(() => {
      setGone(true);
    }, SHORT);
    return () => {
      clearTimeout(timer);
      setGone(false);
    };
  }, [text, stays]);
  return (
    <span role="status" className="flex items-center gap-2 empty:hidden">
      {gone || text === "" ? (
        fallback
      ) : (
        <>
          {look && SIGNS[look]}
          {text}
        </>
      )}
    </span>
  );
}

/** The title of a page, with what can be done on it at the right. */
export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex min-h-9 flex-wrap items-center gap-3">
      <h1
        className="min-w-0 flex-1 basis-60 font-display text-2xl leading-tight font-semibold"
        tabIndex={-1}
      >
        {title}
      </h1>
      <ActionRow>{children}</ActionRow>
    </header>
  );
}

export const CARD = "divide-y divide-line rounded-lg border border-line bg-side";

/** A group of settings: a title and a card with one `Row` for each choice. */
export function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2 font-display text-base leading-snug font-semibold">
        <span aria-hidden="true" className="text-muted">
          {icon}
        </span>
        {title}
      </h2>
      <div className={CARD}>{children}</div>
    </section>
  );
}

/** One choice of a card, with its error below. */
export function Row({ children }: { children: ReactNode }) {
  return <div className="flex min-h-14 flex-col justify-center gap-2 px-4 py-2.5">{children}</div>;
}

/** What a choice is about, with one line more when the name is not enough. */
function Caption({
  children,
  note,
  id,
}: {
  children: ReactNode;
  note?: string | undefined;
  id: string;
}) {
  return (
    <div className="min-w-0 flex-1 basis-40">
      {children}
      {note !== undefined && (
        <p id={id} className="text-xs text-muted">
          {note}
        </p>
      )}
    </div>
  );
}

/** Views of the same thing. A view is made when it is first opened, and keeps what was typed after that. */
export function Tabs<T extends string>({
  label,
  options,
  children,
  between,
}: {
  label: string;
  options: [T, string][];
  children: (option: T, active: boolean) => ReactNode;
  /** News that every view shows. */
  between: ReactNode;
}) {
  const id = useId();
  const [value, setValue] = useState(options[0]?.[0]);
  const [visited, setVisited] = useState([value]);
  const choose = (option: T) => {
    setValue(option);
    if (!visited.includes(option)) setVisited([...visited, option]);
  };
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = options.length - 1;
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key];
    const next = options[to === undefined ? -1 : (to + options.length) % options.length]?.[0];
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };
  return (
    <>
      <div
        role="tablist"
        aria-label={label}
        className="flex rounded-md border border-line bg-side p-0.5"
      >
        {options.map(([option, text], index) => (
          <button
            key={option}
            type="button"
            role="tab"
            id={`${id}-${option}`}
            aria-selected={option === value}
            aria-controls={visited.includes(option) ? `${id}-${option}-view` : undefined}
            tabIndex={option === value ? 0 : -1}
            className="min-h-7.5 flex-1 cursor-pointer rounded-sm px-3 text-muted hover:text-text aria-selected:bg-raised aria-selected:font-medium aria-selected:text-text"
            onClick={() => {
              choose(option);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {between}
      {options.map(
        ([option]) =>
          visited.includes(option) && (
            <div
              key={option}
              role="tabpanel"
              // The keyboard also reaches a view without controls, to scroll it.
              tabIndex={0}
              id={`${id}-${option}-view`}
              aria-labelledby={`${id}-${option}`}
              hidden={option !== value}
              className="flex min-w-0 flex-col gap-5 [[hidden]]:hidden"
            >
              {children(option, option === value)}
            </div>
          ),
      )}
    </>
  );
}

/** How a sync ended, over the foot of the page, so that nothing moves. The rows keep every problem. */
export function Toast(status: ComponentProps<typeof Status>) {
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-5 z-30 flex justify-center">
      <div className="rounded-full border border-line-strong bg-card py-2 pr-4 pl-3.5 shadow-lg has-[[role=status]:empty]:sr-only">
        <Status {...status} />
      </div>
    </div>
  );
}

/** A part that is rarely needed, closed until it is asked for. */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-t border-line">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-muted hover:text-text group-open:text-text">
        <ChevronRight aria-hidden="true" size={15} className="shrink-0 group-open:rotate-90" />
        <h2 className="font-medium">{title}</h2>
      </summary>
      <div className="flex min-w-0 flex-col gap-3.5 pt-1 pb-5">{children}</div>
    </details>
  );
}

interface MessageProps {
  title: string;
  body: string;
  action?: ReactNode;
}

/** One sentence and, when there is something to do, one action. */
export function EmptyState({ title, body, action }: MessageProps) {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-16 text-center">
      <p className="font-display text-xl font-semibold">{title}</p>
      <p className="max-w-prose text-muted">{body}</p>
      {action !== undefined && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** What happened and what still works. */
export function ErrorState({ title, body, action }: MessageProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-md border border-critical p-4"
    >
      <p className="flex items-center gap-2 font-semibold text-critical">
        <CircleAlert aria-hidden="true" size={16} className="shrink-0" />
        {title}
      </p>
      <p className="max-w-prose">{body}</p>
      {action}
    </div>
  );
}

/** For the button with the name of a row: a click anywhere on the row presses it. */
export const WHOLE_ROW =
  "cursor-pointer after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent";

/** Native focus scrolls only the name into view. Keep the quota and notes visible too. */
export function revealRow({ currentTarget }: FocusEvent<HTMLButtonElement>) {
  if (currentTarget.matches(":focus-visible"))
    currentTarget.closest("li")?.scrollIntoView({ block: "nearest" });
}

/** The arrows, Home and End move between the accounts of a list. Tab still visits them one by one. */
export function moveInList(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
  const rows = [
    ...(event.currentTarget.closest("ul")?.querySelectorAll<HTMLElement>("[data-account]") ?? []),
  ];
  const index = rows.indexOf(event.currentTarget);
  const last = rows.length - 1;
  const to = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: last }[event.key];
  if (to === undefined) return;
  // Otherwise the page scrolls too.
  event.preventDefault();
  rows[Math.min(last, Math.max(0, to))]?.focus();
}

/** One line of news above a page, with what can be done about it. */
export const NOTICE =
  "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line bg-card px-3 py-2";

const ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5";

/** Text next to a control. The control is the child, so the label names it. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={`${ROW} w-full`}>
      {label}
      {children}
    </label>
  );
}

export const INPUT = "min-h-9 max-w-full rounded-md border border-line-strong bg-bg px-2.5";

/** An input next to its label. They all have one width, so that their edges line up. */
export const FIELD = `${INPUT} w-52`;

/** The error of a form, announced when it appears. */
export function FormError({ text }: { text: string | undefined }) {
  return (
    <p role="alert" className="text-critical empty:hidden">
      {text}
    </p>
  );
}

/** A list with one chosen option. */
export function Choice<T extends string>({
  label,
  hidden = false,
  value,
  options,
  onChange,
}: {
  label: string;
  /** Only screen readers need the label, and the list takes the whole line. */
  hidden?: boolean;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className={ROW}>
      <label htmlFor={id} className={hidden ? "sr-only" : undefined}>
        {label}
      </label>
      <select
        id={id}
        className={`${hidden ? `${INPUT} w-full` : FIELD} cursor-pointer`}
        value={value}
        onChange={(event) => {
          const chosen = options.find(([option]) => option === event.target.value);
          if (chosen) onChange(chosen[0]);
        }}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A few short options, all in sight. */
export function Segments<T extends string>({
  label,
  hidden = false,
  value,
  options,
  onChange,
}: {
  label: string;
  /** Only screen readers need the label. */
  hidden?: boolean;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-labelledby={`${name}-label`} className={hidden ? "flex" : ROW}>
      <span id={`${name}-label`} className={hidden ? "sr-only" : ""}>
        {label}
      </span>
      <div className="flex flex-wrap rounded-md border border-line bg-side p-0.5">
        {options.map(([option, text]) => (
          <label
            key={option}
            className="relative flex min-h-7.5 cursor-pointer items-center rounded-sm px-3 text-muted hover:text-text has-checked:bg-raised has-checked:font-medium has-checked:text-text has-focus-visible:outline-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name={name}
              className="absolute inset-0 cursor-pointer appearance-none outline-none"
              checked={option === value}
              onChange={() => {
                onChange(option);
              }}
            />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Something that is on or off. A click anywhere on its line changes it. */
export function Switch({
  label,
  note,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  note?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="relative flex items-center justify-between gap-4">
      <Caption note={note} id={`${id}-note`}>
        <label
          htmlFor={id}
          className={`after:absolute after:inset-0 ${disabled ? "" : "cursor-pointer"}`}
        >
          {label}
        </label>
      </Caption>
      <input
        id={id}
        type="checkbox"
        className="switch"
        aria-describedby={note === undefined ? undefined : `${id}-note`}
        disabled={disabled}
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
    </div>
  );
}
