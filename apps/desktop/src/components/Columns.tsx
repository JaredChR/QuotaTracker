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
  columns: Column[];
  max: number;
  /** Texts of the axis, from top to bottom. */
  scale: [string, string];
  /** Heading of the first column of the table. */
  heading: string;
  /** The column to describe while the pointer is elsewhere. */
  main: number | undefined;
}

/** Columns with one colour. The line above follows the pointer, and the table has every value in words. */
export function Columns({ title, columns, max, scale, heading, main }: Props) {
  const { t } = useTranslation();
  const [pointed, setPointed] = useState<number>();
  const shown = columns.find(({ key }) => key === (pointed ?? main));
  const middle = columns[Math.floor(columns.length / 2)];
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap justify-between gap-x-4">
        <span className="font-semibold">{title}</span>
        {shown !== undefined && (
          <span aria-hidden="true" data-readout>
            <strong>{shown.text}</strong> <span className="text-muted">{shown.label}</span>
          </span>
        )}
      </figcaption>
      <div aria-hidden="true" className="flex gap-2">
        <div className="flex h-32 w-10 flex-col justify-between text-right text-xs text-muted">
          <span>{scale[0]}</span>
          <span>{scale[1]}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="flex h-32 border-y border-line"
            onPointerLeave={() => {
              setPointed(undefined);
            }}
          >
            {columns.map(({ key, value }) => (
              <div
                key={key}
                data-column
                className={`flex min-w-0 flex-1 items-end justify-center px-px ${key === shown?.key ? "bg-card" : ""}`}
                onPointerEnter={() => {
                  setPointed(key);
                }}
              >
                {value === null ? (
                  <div className="quota-unknown-bar h-1.5 w-full max-w-6 rounded-sm" />
                ) : (
                  <div
                    className={`quota-fill w-full max-w-6 rounded-t-xs ${key === shown?.key ? "bg-accent" : "bg-line-strong"}`}
                    style={{ height: `${String(max > 0 ? (value / max) * 100 : 0)}%` }}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-between text-xs text-muted">
            <span>{columns[0]?.label}</span>
            <span>{middle?.label}</span>
            <span>{columns.at(-1)?.label}</span>
          </div>
        </div>
      </div>
      <details>
        <summary className="cursor-pointer text-muted">{t("insights.table")}</summary>
        <table className="mt-2 text-left">
          <caption className="sr-only">{title}</caption>
          <thead className="text-muted">
            <tr>
              <th scope="col" className="pr-6 font-normal">
                {heading}
              </th>
              <th scope="col" className="font-normal">
                {t("insights.use")}
              </th>
            </tr>
          </thead>
          <tbody>
            {columns.map(({ key, label, text }) => (
              <tr key={key} className="border-t border-line">
                <th scope="row" className="pr-6 font-normal">
                  {label}
                </th>
                <td className="tabular-nums">{text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
