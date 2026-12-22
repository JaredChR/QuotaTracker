import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  primary?: boolean;
}

/** A button drawn as `[ text ]`. */
export function Button({ primary = false, className = "", children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`min-h-7 cursor-pointer px-1.5 whitespace-nowrap hover:bg-raised active:underline disabled:cursor-default disabled:text-muted disabled:no-underline ${primary ? "font-semibold text-accent" : ""} ${className}`}
      {...rest}
    >
      <span aria-hidden="true">{"[ "}</span>
      {children}
      <span aria-hidden="true">{" ]"}</span>
    </button>
  );
}

/** A section with its title on a line, as in a text interface. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="h-px w-4 bg-line-strong" />
        <h2 className="font-semibold text-accent">{title}</h2>
        <span aria-hidden="true" className="h-px flex-1 bg-line" />
      </div>
      <div className="flex flex-col gap-3 pl-6.5">{children}</div>
    </section>
  );
}

/** `argos:~$ page`, the title of every window. */
export function Prompt({ page }: { page?: string }) {
  const { t } = useTranslation();
  return (
    <h1 className="text-[15px] font-semibold" tabIndex={-1}>
      <span className="text-accent lowercase">{t("app.name")}</span>
      <span aria-hidden="true" className="text-muted">
        {":~$ "}
      </span>
      {page !== undefined && (
        <>
          <span className="lowercase">{page}</span>
          <span aria-hidden="true" className="ml-1.5 inline-block h-4 w-2 bg-accent align-[-3px]" />
        </>
      )}
    </h1>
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
    <div className="flex flex-col items-start gap-2">
      <p className="font-semibold">{title}</p>
      <p className="max-w-prose text-muted">{body}</p>
      {action}
    </div>
  );
}

/** What happened and what still works. */
export function ErrorState({ title, body, action }: MessageProps) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 border border-critical p-3">
      <p className="font-semibold text-critical">
        <span aria-hidden="true">{"! "}</span>
        {title}
      </p>
      <p className="max-w-prose">{body}</p>
      {action}
    </div>
  );
}

/** Text next to a control. The control is the child, so the label names it. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex max-w-lg flex-wrap items-center justify-between gap-2">
      {label}
      {children}
    </label>
  );
}

export const INPUT = "min-h-7 border border-line-strong bg-bg px-2 text-text";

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
  return (
    <label className="flex max-w-lg flex-wrap items-center justify-between gap-2">
      {label}
      <select
        className="min-h-7 max-w-full border border-line-strong bg-bg px-2 text-text"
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
    </label>
  );
}
