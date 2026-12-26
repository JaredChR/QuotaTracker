import { Check, ChevronRight, CircleAlert } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useEffect, useId, useState } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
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

/**
 * How an action ended, inside the `ActionRow` of its button. It leaves by itself, unless it has to stay.
 * It goes on the side where the button does not have to move.
 */
export function Status({
  text,
  good = false,
  stays = false,
}: {
  text: string;
  good?: boolean;
  stays?: boolean;
}) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (stays) return;
    const timer = setTimeout(() => {
      setGone(true);
    }, SHORT);
    return () => {
      clearTimeout(timer);
      setGone(false);
    };
  }, [text, stays]);
  return (
    <span role="status" className="flex items-center gap-1.5 text-muted empty:hidden">
      {!gone && text !== "" && (
        <>
          {good && <Check aria-hidden="true" size={14} className="shrink-0" />}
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
      <div className="divide-y divide-line rounded-lg border border-line bg-side">{children}</div>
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

/** A part of an open account that is always in sight. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3.5 border-t border-line pt-4 pb-4">
      <h2 className="font-display text-base leading-snug font-semibold">{title}</h2>
      {children}
    </section>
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
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className={ROW}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className={`${FIELD} cursor-pointer`}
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
