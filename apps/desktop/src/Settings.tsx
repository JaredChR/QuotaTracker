import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { AlertSettings } from "./components/AlertSettings";
import { DataSettings } from "./components/DataSettings";
import { Choice, FormError, Section, Segments, Switch } from "./components/ui";
import { UpdateSettings, type useUpdates } from "./components/Updates";
import type { Preferences } from "./generated/Preferences";
import { changeLocale } from "./i18n";
import { getAutostart, setAutostart, setPreferences } from "./ipc";
import { useCommand } from "./overview";

const THEMES = ["auto", "light", "dark"] as const;
const LANGUAGES = ["auto", "es", "en"] as const;

interface Props {
  preferences: Preferences;
  updates: ReturnType<typeof useUpdates>;
  version: string | undefined;
  now: number;
  onChange: (preferences: Preferences) => void;
}

export function Settings({ preferences, updates, version, now, onChange }: Props) {
  const { t } = useTranslation();
  const [result, setResult] = useState<{ of: keyof Preferences; end: "saved" | "failed" }>();

  const save = async (of: keyof Preferences, changes: Partial<Preferences>) => {
    setResult(undefined);
    try {
      const appearance = await setPreferences({ ...preferences, ...changes });
      await changeLocale(appearance.locale);
      onChange(appearance.preferences);
      setResult({ of, end: "saved" });
    } catch {
      setResult({ of, end: "failed" });
    }
  };

  // The control already shows the new value, so only screen readers hear that it was saved.
  const status = (of: keyof Preferences) => (
    <p
      role="status"
      className={result?.end === "failed" ? "text-critical empty:hidden" : "sr-only"}
    >
      {result?.of === of && t(`settings.${result.end}`)}
    </p>
  );

  return (
    <>
      <Section title={t("settings.general")}>
        <Autostart />
        <Choice
          label={t("settings.language")}
          value={preferences.language}
          options={LANGUAGES.map((language) => [language, t(`settings.languages.${language}`)])}
          onChange={(language) => void save("language", { language })}
        />
        {status("language")}
      </Section>
      <Section title={t("settings.appearance")}>
        <Segments
          label={t("settings.theme")}
          value={preferences.theme}
          options={THEMES.map((theme) => [theme, t(`settings.themes.${theme}`)])}
          onChange={(theme) => void save("theme", { theme })}
        />
        {status("theme")}
      </Section>
      <Section title={t("alerts.title")}>
        <AlertSettings />
      </Section>
      <Section title={t("settings.data")}>
        <DataSettings />
      </Section>
      <Section title={t("updates.title")}>
        {version !== undefined && <p>{t("app.version", { version })}</p>}
        <UpdateSettings updates={updates} now={now} />
      </Section>
    </>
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
