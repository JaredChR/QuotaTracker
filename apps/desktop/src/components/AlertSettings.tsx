import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AlertSettings as Settings } from "../generated/AlertSettings";
import type { Quiet } from "../generated/Quiet";
import { getAlertSettings, setAlertSettings } from "../ipc";
import { useCommand } from "../overview";
import { FormError, INPUT, Switch } from "./ui";

/** In percentages used, which the page shows as what is left. */
const THRESHOLDS = [50, 75, 90, 100];
const NIGHT: Quiet = { from: 22 * 60, to: 8 * 60 };

const toText = (minute: number) =>
  [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, "0")).join(":");

/** `undefined` while the user is still typing. */
function toMinute(text: string): number | undefined {
  const [hours, minutes] = text.split(":").map(Number);
  return hours === undefined || minutes === undefined || Number.isNaN(hours + minutes)
    ? undefined
    : hours * 60 + minutes;
}

/** Each change is saved at once. */
export function AlertSettings() {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [settings, setSettings] = useState<Settings>();
  useEffect(() => {
    getAlertSettings().then(setSettings, () => undefined);
  }, []);
  if (settings === undefined) return null;
  const save = (changes: Partial<Settings>) => {
    const next = { ...settings, ...changes };
    run(
      () => setAlertSettings(next),
      () => {
        setSettings(next);
      },
    );
  };
  const check = (label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <Switch label={label} disabled={busy} checked={checked} onChange={onChange} />
  );
  const time = (side: keyof Quiet, quiet: Quiet) => (
    <label className="flex items-center justify-between gap-3">
      {t(`alerts.${side}`)}
      <input
        type="time"
        className={INPUT}
        value={toText(quiet[side])}
        onChange={(event) => {
          const minute = toMinute(event.target.value);
          if (minute !== undefined) save({ quiet: { ...quiet, [side]: minute } });
        }}
      />
    </label>
  );
  const { quiet, thresholds } = settings;
  return (
    <>
      {check(t("alerts.notify"), settings.notify, (notify) => {
        save({ notify });
      })}
      <p className="max-w-prose text-muted">{t("alerts.notifyHelp")}</p>
      <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <legend className="mb-2">{t("alerts.left")}</legend>
        {THRESHOLDS.map((percent) => (
          <label
            key={percent}
            className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md border border-line px-3 hover:border-line-strong has-checked:border-line-strong has-checked:bg-card"
          >
            <input
              type="checkbox"
              className="check"
              disabled={busy}
              checked={thresholds.includes(percent)}
              onChange={(event) => {
                const on = event.target.checked;
                save({
                  thresholds: THRESHOLDS.filter((p) =>
                    p === percent ? on : thresholds.includes(p),
                  ),
                });
              }}
            />
            {percent === 100
              ? t("alerts.nothing")
              : t("alerts.percent", { percent: 100 - percent })}
          </label>
        ))}
      </fieldset>
      {check(t("alerts.resets"), settings.resets, (resets) => {
        save({ resets });
      })}
      {check(t("alerts.problems"), settings.problems, (problems) => {
        save({ problems });
      })}
      <div className="flex flex-col gap-3.5">
        {check(t("alerts.quiet"), quiet !== null, (on) => {
          save({ quiet: on ? NIGHT : null });
        })}
        {quiet !== null && (
          <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
            {time("from", quiet)}
            {time("to", quiet)}
          </div>
        )}
      </div>
      <FormError text={error} />
    </>
  );
}
