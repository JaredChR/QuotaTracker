import { CircleAlert } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useId } from "react";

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
      className={`inline-flex min-h-7.5 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-1 font-medium disabled:cursor-default disabled:border-line disabled:bg-transparent disabled:text-muted ${LOOKS[look ?? "default"]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** A title and what it is about, next to each other when there is room. Lines separate sections, not boxes. */
export function Section({
  title,
  action,
  wide = false,
  children,
}: {
  title: string;
  action?: ReactNode;
  /** For tables and charts: the title goes above. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`grid gap-x-8 gap-y-3 border-line not-first:border-t not-first:pt-6 ${wide ? "" : "md:grid-cols-[176px_minmax(0,1fr)]"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 self-start">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className="flex min-w-0 flex-col gap-3.5">{children}</div>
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

export const INPUT = "min-h-7.5 max-w-full rounded-md border border-line-strong bg-bg px-2.5";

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
  inline = false,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  /** Part of a sentence, so without a frame. */
  inline?: boolean;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className={inline ? "flex items-center gap-1.5" : ROW}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className={
          inline
            ? "cursor-pointer rounded-sm border-b border-line-strong bg-transparent font-semibold"
            : `${INPUT} min-w-44 cursor-pointer`
        }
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
