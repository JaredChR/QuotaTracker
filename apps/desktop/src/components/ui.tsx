import { ChevronDown, CircleAlert } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useId } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The main action of the page, or one without a frame for actions that repeat. */
  look?: "primary" | "plain" | undefined;
}

const LOOKS = {
  primary: "border-transparent bg-accent text-on-accent hover:bg-accent-strong",
  plain: "border-transparent hover:bg-raised",
  default: "border-line bg-raised hover:border-line-strong",
};

export function Button({ look, className = "", children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-8 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-1 font-semibold disabled:cursor-default disabled:border-line disabled:bg-transparent disabled:text-muted ${LOOKS[look ?? "default"]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

const PANEL = "rounded-xl border border-line bg-card";

/** A title and its panel. With `bare`, the content brings its own panels. */
export function Section({
  title,
  action,
  bare = false,
  children,
}: {
  title: string;
  action?: ReactNode;
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {action}
      </div>
      {bare ? children : <div className={`flex flex-col gap-3.5 p-4 ${PANEL}`}>{children}</div>}
    </section>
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
    <div className={`flex flex-col items-center gap-2 px-5 py-10 text-center ${PANEL}`}>
      <p className="font-display text-lg font-semibold">{title}</p>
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
      className="flex flex-col items-start gap-2 rounded-xl border border-critical bg-card p-4"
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

/** One line of news above a page, with what can be done about it. */
export const NOTICE =
  "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-card px-4 py-2.5";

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

export const INPUT = "min-h-8 max-w-full rounded-lg border border-line-strong bg-bg px-2.5";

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
      <span className="relative max-w-full">
        <select
          id={id}
          className={`${INPUT} w-full cursor-pointer appearance-none truncate pr-8`}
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
        <ChevronDown
          aria-hidden="true"
          size={14}
          className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"
        />
      </span>
    </div>
  );
}

/** Something that is on or off. */
export function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`${ROW} w-full flex-nowrap ${disabled ? "" : "cursor-pointer"}`}>
      {label}
      <input
        type="checkbox"
        className="switch"
        disabled={disabled}
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
    </label>
  );
}
