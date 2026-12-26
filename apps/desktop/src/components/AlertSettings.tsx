import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AlertSettings as Settings } from "../generated/AlertSettings";
import type { Quiet } from "../generated/Quiet";
import { getAlertSettings, setAlertSettings } from "../ipc";
import { useCommand } from "../overview";
import { TimePicker } from "./Picker";
import { FormError, Row, Switch } from "./ui";

/** In percentages used, which the page shows as what is left. */
const THRESHOLDS = [50, 75, 90, 100];
const NIGHT: Quiet = { from: 22 * 60, to: 8 * 60 };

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
  const check = (
    label: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
    note?: string,
  ) => (
    <Switch
      label={label}
      {...(note !== undefined && { note })}
      disabled={busy}
      checked={checked}
      onChange={onChange}
    />
  );
  const time = (side: keyof Quiet, quiet: Quiet) => (
    <div className="flex items-center gap-2.5">
      <TimePicker
        label={t(`alerts.${side}`)}
        value={quiet[side]}
        onChange={(minute) => {
          save({ quiet: { ...quiet, [side]: minute } });
        }}
      />
    </div>
  );
  const { quiet, thresholds } = settings;
  return (
    <>
      <Row>
        {check(
          t("alerts.notify"),
          settings.notify,
          (notify) => {
            save({ notify });
          },
          t("alerts.notifyHelp"),
        )}
      </Row>
      <Row>
        <div
          role="group"
          aria-labelledby="alert-levels"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
        >
          <span id="alert-levels">{t("alerts.left")}</span>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {THRESHOLDS.map((percent) => (
              <label key={percent} className="flex min-h-8 cursor-pointer items-center gap-2">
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
          </div>
        </div>
      </Row>
      <Row>
        {check(t("alerts.resets"), settings.resets, (resets) => {
          save({ resets });
        })}
      </Row>
      <Row>
        {check(t("alerts.problems"), settings.problems, (problems) => {
          save({ problems });
        })}
      </Row>
      <Row>
        {check(
          t("alerts.quiet"),
          quiet !== null,
          (on) => {
            save({ quiet: on ? NIGHT : null });
          },
          t("alerts.quietHelp"),
        )}
        {quiet !== null && (
          <div className="flex flex-wrap gap-x-6 gap-y-2 pb-1">
            {time("from", quiet)}
            {time("to", quiet)}
          </div>
        )}
        <FormError text={error} />
      </Row>
    </>
  );
}
