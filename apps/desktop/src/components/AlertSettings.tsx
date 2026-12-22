import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AlertSettings as Settings } from "../generated/AlertSettings";
import type { Quiet } from "../generated/Quiet";
import { getAlertSettings, setAlertSettings } from "../ipc";
import { useCommand } from "../overview";
import { FormError, INPUT } from "./console";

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
    <label key={label} className="flex items-center gap-2">
      <input
        type="checkbox"
        className="size-4 accent-accent"
        disabled={busy}
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      {label}
    </label>
  );
  const time = (side: keyof Quiet, quiet: Quiet) => (
    <label className="flex items-center gap-2">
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
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <legend className="float-left mr-4">{t("alerts.used")}</legend>
        {THRESHOLDS.map((percent) =>
          check(t("alerts.percent", { percent }), thresholds.includes(percent), (on) => {
            save({
              thresholds: THRESHOLDS.filter((p) => (p === percent ? on : thresholds.includes(p))),
            });
          }),
        )}
      </fieldset>
      {check(t("alerts.resets"), settings.resets, (resets) => {
        save({ resets });
      })}
      {check(t("alerts.problems"), settings.problems, (problems) => {
        save({ problems });
      })}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {check(t("alerts.quiet"), quiet !== null, (on) => {
          save({ quiet: on ? NIGHT : null });
        })}
        {quiet !== null && (
          <>
            {time("from", quiet)}
            {time("to", quiet)}
          </>
        )}
      </div>
      <FormError text={error} />
    </>
  );
}
