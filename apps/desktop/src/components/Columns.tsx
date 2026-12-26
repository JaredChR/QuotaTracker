import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export interface Column {
  key: number;
  label: string;
  /** From 0 to `max`. `null` is no data and is drawn as such. */
  value: number | null;
  /** The value in words. */
  text: string;
}

interface Props {
  title: string;
  /** What the chart says, before anyone reads it. */
  headline: string;
  note: string;
  /** A control that changes only this chart. */
  action?: ReactNode;
  columns: Column[];
  max: number;
  /** Texts of the axis, from top to bottom. */
  scale: [string, string, string];
  /** Heading of the first column of the table. */
  heading: string;
  /** The column that the headline is about. */
  main: number | undefined;
  /** Whether the column in this place has its label below. */
  labelled: (index: number) => boolean;
}

const percent = (part: number) => `${String(part * 100)}%`;

/** Neighbours without data, as one gap instead of one mark for each. */
function gapsOf(columns: Column[]): { start: number; length: number }[] {
  const gaps: { start: number; length: number }[] = [];
  columns.forEach(({ value }, index) => {
    if (value !== null) return;
    const last = gaps.at(-1);
    if (last !== undefined && last.start + last.length === index) last.length++;
    else gaps.push({ start: index, length: 1 });
  });
  return gaps;
}

/** Columns with one colour. The table below has every value in words. */
export function Columns({
  title,
  headline,
  note,
  action,
  columns,
  max,
  scale,
  heading,
  main,
  labelled,
}: Props) {
  const { t } = useTranslation();
  const [pointed, setPointed] = useState<number>();
  const share = (value: number | null) => (value === null || max <= 0 ? 0 : value / max);
  const centre = (index: number) => (index + 0.5) / columns.length;
  const at = columns.findIndex(({ key }) => key === pointed);
  const shown = columns[at];
  return (
    <figure className="flex min-w-0 flex-col">
      <figcaption
        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ${action === undefined ? "" : "min-h-9"}`}
      >
        <span className={action === undefined ? "sr-only" : ""}>{title}</span>
        {action}
      </figcaption>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <strong className="font-display text-[26px] leading-tight font-semibold">{headline}</strong>
        <span className="text-xs text-muted">{note}</span>
      </p>
      <div aria-hidden="true" className="mt-5 flex text-xs text-muted">
        <div className="flex h-36 w-11 shrink-0 flex-col justify-between">
          {scale.map((text, index) => (
            <span key={index} className="flex h-0 items-center">
              {text}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="relative h-36"
            onPointerLeave={() => {
              setPointed(undefined);
            }}
          >
            <div className="absolute inset-0 flex flex-col justify-between">
              {scale.map((_, index) => (
                <div key={index} className="h-px bg-line last:bg-line-strong" />
              ))}
            </div>
            {gapsOf(columns).map(({ start, length }) => (
              <div
                key={start}
                className="no-data absolute inset-y-px grid place-items-center overflow-hidden"
                style={{
                  left: percent(start / columns.length),
                  width: percent(length / columns.length),
                }}
              >
                {length >= columns.length / 4 && (
                  <span className="rounded-sm bg-bg px-2 py-0.5 whitespace-nowrap first-letter:uppercase">
                    {t("insights.noData")}
                  </span>
                )}
              </div>
            ))}
            <div className="absolute inset-0 flex">
              {columns.map(({ key, value }) => (
                <div
                  key={key}
                  data-column
                  className="flex min-w-0 flex-1 items-end justify-center px-0.5 hover:bg-raised/50"
                  onPointerEnter={() => {
                    setPointed(key);
                  }}
                >
                  {value !== null && (
                    <div
                      className={`quota-fill min-h-0.5 w-full max-w-6 rounded-t-sm ${key === (pointed ?? main) ? "bg-accent" : "bg-line-strong/70"}`}
                      style={{ height: percent(share(value)) }}
                    />
                  )}
                </div>
              ))}
            </div>
            {shown !== undefined && (
              <div
                data-readout
                className="pointer-events-none absolute z-10 rounded-md border border-line-strong bg-bg px-2.5 py-1 whitespace-nowrap shadow-lg"
                // It moves less than the pointer, so it never leaves the chart.
                style={{
                  left: percent(centre(at)),
                  bottom: `calc(${percent(share(shown.value))} + 8px)`,
                  transform: `translateX(-${percent(centre(at))})`,
                }}
              >
                <strong className="font-semibold text-text">{shown.text}</strong> {shown.label}
              </div>
            )}
          </div>
          <div className="relative mt-2 h-4">
            {columns.map(
              ({ key, label }, index) =>
                labelled(index) && (
                  <span
                    key={key}
                    className="absolute -translate-x-1/2 whitespace-nowrap"
                    style={{ left: `clamp(18px, ${percent(centre(index))}, calc(100% - 18px))` }}
                  >
                    {label}
                  </span>
                ),
            )}
          </div>
        </div>
      </div>
      <details className="mt-3">
        <summary className="w-fit cursor-pointer text-xs text-muted hover:text-text">
          {t("insights.table")}
        </summary>
        <table className="mt-2 w-full table-fixed text-left">
          <caption className="sr-only">{title}</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="pb-1.5 font-normal">
                {heading}
              </th>
              <th scope="col" className="pb-1.5 font-normal">
                {t("insights.use")}
              </th>
            </tr>
          </thead>
          <tbody>
            {columns.map(({ key, label, text }) => (
              <tr key={key} className="*:border-t *:border-line *:py-1">
                <th scope="row" className="font-normal">
                  {label}
                </th>
                <td>{text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
