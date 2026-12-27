import type { ReactNode } from "react";
import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ManualLimit } from "../generated/ManualLimit";
import type { ManualValue } from "../generated/ManualValue";
import type { QuotaView } from "../generated/QuotaView";
import { toLocalInput } from "../time";
import { DatePicker } from "./Picker";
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
  /** Only where there is something to close. */
  onCancel?: () => void;
}

export function ManualForm({
  limits,
  windows = [],
  busy,
  error,
  submit,
  status,
  onSubmit,
  onCancel,
}: Props) {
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
      <div className="grid w-full max-w-110 grid-cols-[auto_5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2">
        {/* Every field says its limit and its column in its own name. */}
        <span />
        <span aria-hidden="true" className="text-xs text-muted">
          {t("manual.left")}
        </span>
        <span aria-hidden="true" className="text-xs text-muted">
          {t("manual.reset")}
        </span>
        {typed.map(({ limit, left, reset }) => {
          const name = nameOf(LIMITS[limit].name);
          return (
            <Fragment key={limit}>
              <span aria-hidden="true">{name}</span>
              <span className="relative">
                <input
                  aria-label={t("manual.leftOf", { limit: name })}
                  className={`${INPUT} w-full pr-7 text-right`}
                  inputMode="numeric"
                  maxLength={3}
                  value={left}
                  onChange={(event) => {
                    change(limit, { left: event.target.value });
                  }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted"
                >
                  %
                </span>
              </span>
              <span className="min-w-0">
                <DatePicker
                  label={t("manual.resetOf", { limit: name })}
                  hideLabel
                  time
                  value={reset}
                  onChange={(next) => {
                    change(limit, { reset: next });
                  }}
                />
              </span>
            </Fragment>
          );
        })}
      </div>
      <p className="max-w-prose text-xs text-muted">{t("manual.help")}</p>
      <FormError text={invalid ?? error} />
      {onCancel === undefined ? (
        <ActionRow>
          <Button type="submit" look="primary" disabled={busy}>
            {submit}
          </Button>
          {status}
        </ActionRow>
      ) : (
        <div className="flex flex-wrap justify-end gap-2 self-stretch">
          <Button onClick={onCancel}>{t("add.cancel")}</Button>
          <Button type="submit" look="primary" disabled={busy}>
            {submit}
          </Button>
        </div>
      )}
    </form>
  );
}
