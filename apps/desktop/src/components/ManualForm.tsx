import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ManualLimit } from "../generated/ManualLimit";
import type { ManualValue } from "../generated/ManualValue";
import type { QuotaView } from "../generated/QuotaView";
import { toLocalInput } from "../time";
import { ActionRow, Button, FormError, INPUT } from "./ui";
import { useWindowName } from "./quota";

const LIMITS = {
  five_hours: { id: "manual/300", name: { kind: "rolling", minutes: 300 } },
  weekly: { id: "manual/weekly", name: { kind: "weekly" } },
  monthly: { id: "manual/monthly", name: { kind: "monthly" } },
} as const;

interface Typed {
  limit: ManualLimit;
  left: string;
  reset: string;
}

/** `undefined` when some text is not a whole number from 0 to 100. */
export function parseTyped(typed: Typed[]): ManualValue[] | undefined {
  const values: ManualValue[] = [];
  for (const { limit, left, reset } of typed) {
    if (left.trim() === "" && reset === "") continue;
    if (!/^\d{1,3}$/.test(left.trim()) || Number(left) > 100) return undefined;
    values.push({
      limit,
      percentLeft: Number(left),
      // Without a zone, the text is in the local time of the user.
      resetsAt: reset === "" ? null : new Date(reset).getTime(),
    });
  }
  return values;
}

interface Props {
  /** Limits that this provider shows. */
  limits: ManualLimit[];
  /** Values to start with. */
  windows?: QuotaView[];
  busy: boolean;
  error: string | undefined;
  submit: string;
  /** How saving ended. */
  status?: ReactNode;
  onSubmit: (values: ManualValue[]) => void;
}

export function ManualForm({ limits, windows = [], busy, error, submit, status, onSubmit }: Props) {
  const { t } = useTranslation();
  const nameOf = useWindowName();
  const [invalid, setInvalid] = useState<string>();
  const [typed, setTyped] = useState<Typed[]>(() =>
    limits.map((limit) => {
      const known = windows.find(({ id }) => id === LIMITS[limit].id);
      return {
        limit,
        left: known?.left == null ? "" : String(Math.floor(known.left)),
        reset: known?.left == null || !known.reset ? "" : toLocalInput(known.reset.at),
      };
    }),
  );
  const change = (limit: ManualLimit, changes: Partial<Typed>) => {
    setTyped(typed.map((row) => (row.limit === limit ? { ...row, ...changes } : row)));
  };

  return (
    <form
      noValidate
      className="flex flex-col items-start gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const values = parseTyped(typed);
        setInvalid(values === undefined ? t("error.invalid_percent") : undefined);
        if (values !== undefined) onSubmit(values);
      }}
    >
      <p className="max-w-prose text-muted">{t("manual.help")}</p>
      {typed.map(({ limit, left, reset }) => (
        <fieldset key={limit} className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <legend className="float-left w-16 text-muted">{nameOf(LIMITS[limit].name)}</legend>
          <label className="flex items-center gap-2">
            {t("manual.left")}
            <input
              className={`${INPUT} w-16`}
              inputMode="numeric"
              maxLength={3}
              value={left}
              onChange={(event) => {
                change(limit, { left: event.target.value });
              }}
            />
          </label>
          <label className="flex items-center gap-2">
            {t("manual.reset")}
            <input
              type="datetime-local"
              className={INPUT}
              value={reset}
              onChange={(event) => {
                change(limit, { reset: event.target.value });
              }}
            />
          </label>
        </fieldset>
      ))}
      <FormError text={invalid ?? error} />
      <ActionRow>
        <Button type="submit" look="primary" disabled={busy}>
          {submit}
        </Button>
        {status}
      </ActionRow>
    </form>
  );
}
