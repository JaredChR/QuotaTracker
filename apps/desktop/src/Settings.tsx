import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { AdvisorSettings } from "./components/Advisor";
import { AlertSettings } from "./components/AlertSettings";
import { Choice, FormError, Section, Switch } from "./components/ui";
import { UpdateSettings, type useUpdates } from "./components/Updates";
import type { Preferences } from "./generated/Preferences";
import { changeLocale } from "./i18n";
import { getAutostart, setAutostart, setPreferences } from "./ipc";
import { useCommand } from "./overview";

const THEMES = ["dark", "light", "auto"] as const;
const LANGUAGES = ["auto", "es", "en"] as const;

interface Props {
  preferences: Preferences;
  updates: ReturnType<typeof useUpdates>;
  now: number;
  onChange: (preferences: Preferences) => void;
}

export function Settings({ preferences, updates, now, onChange }: Props) {
  const { t } = useTranslation();
  const [result, setResult] = useState<"saved" | "failed">();

  const save = async (changes: Partial<Preferences>) => {
    setResult(undefined);
    try {
      const appearance = await setPreferences({ ...preferences, ...changes });
      await changeLocale(appearance.locale);
      onChange(appearance.preferences);
      setResult("saved");
    } catch {
      setResult("failed");
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Section title={t("settings.appearance")}>
        <Choice
          label={t("settings.theme")}
          value={preferences.theme}
          options={THEMES.map((theme) => [theme, t(`settings.themes.${theme}`)])}
          onChange={(theme) => void save({ theme })}
        />
        <Choice
          label={t("settings.language")}
          value={preferences.language}
          options={LANGUAGES.map((language) => [language, t(`settings.languages.${language}`)])}
          onChange={(language) => void save({ language })}
        />
        <p
          role="status"
          className={`empty:hidden ${result === "failed" ? "text-critical" : "text-muted"}`}
        >
          {result !== undefined && t(`settings.${result}`)}
        </p>
      </Section>
      <Section title={t("alerts.title")}>
        <AlertSettings />
      </Section>
      <Section title={t("advisor.title")}>
        <AdvisorSettings />
      </Section>
      <Section title={t("settings.start")}>
        <Autostart />
      </Section>
      <Section title={t("updates.title")}>
        <UpdateSettings updates={updates} now={now} />
      </Section>
    </div>
  );
}

/** Windows keeps this value, because the user can also change it there. */
function Autostart() {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [enabled, setEnabled] = useState<boolean>();
  useEffect(() => {
    getAutostart().then(setEnabled, () => undefined);
  }, []);
  return (
    <>
      <Switch
        label={t("settings.autostart")}
        disabled={busy || enabled === undefined}
        checked={enabled ?? false}
        onChange={(wanted) => {
          run(
            () => setAutostart(wanted),
            () => {
              setEnabled(wanted);
            },
          );
        }}
      />
      <FormError text={error} />
    </>
  );
}
