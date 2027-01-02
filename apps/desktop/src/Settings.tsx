import { Bell, Database, Palette, RefreshCw, SlidersHorizontal, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { AlertSettings } from "./components/AlertSettings";
import { DataSettings } from "./components/DataSettings";
import { PhoneSettings } from "./components/PhoneSettings";
import { Choice, FormError, Row, Section, Segments, Switch } from "./components/ui";
import { UpdateSettings, type useUpdates } from "./components/Updates";
import type { Preferences } from "./generated/Preferences";
import { changeLocale } from "./i18n";
import { getAutostart, setAutostart, setPreferences } from "./ipc";
import { useCommand } from "./overview";
import { uses24Hours } from "./time";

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
  const { t, i18n } = useTranslation();
  const [result, setResult] = useState<{ of: keyof Preferences; end: "saved" | "failed" }>();

  const save = async (of: keyof Preferences, changes: Partial<Preferences>) => {
    setResult(undefined);
    try {
      const appearance = await setPreferences({ ...preferences, ...changes });
      await changeLocale(appearance.locale, appearance.preferences.hours24);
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
      <Section title={t("settings.general")} icon={<SlidersHorizontal size={16} />}>
        <Autostart />
        <Row>
          <Choice
            label={t("settings.language")}
            value={preferences.language}
            options={LANGUAGES.map((language) => [language, t(`settings.languages.${language}`)])}
            onChange={(language) => void save("language", { language })}
          />
          {status("language")}
        </Row>
        <Row>
          <Switch
            label={t("settings.hours24")}
            note={t("settings.hours24Help")}
            disabled={false}
            checked={uses24Hours(i18n.language)}
            onChange={(hours24) => void save("hours24", { hours24 })}
          />
          {status("hours24")}
        </Row>
      </Section>
      <Section title={t("settings.appearance")} icon={<Palette size={16} />}>
        <Row>
          <Segments
            label={t("settings.theme")}
            value={preferences.theme}
            options={THEMES.map((theme) => [theme, t(`settings.themes.${theme}`)])}
            onChange={(theme) => void save("theme", { theme })}
          />
          {status("theme")}
        </Row>
      </Section>
      <Section title={t("alerts.title")} icon={<Bell size={16} />}>
        <AlertSettings />
      </Section>
      <Section title={t("settings.data")} icon={<Database size={16} />}>
        <DataSettings />
      </Section>
      <Section title={t("phone.title")} icon={<Smartphone size={16} />}>
        <PhoneSettings />
      </Section>
      <Section title={t("updates.title")} icon={<RefreshCw size={16} />}>
        <UpdateSettings updates={updates} version={version} now={now} />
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
    <Row>
      <Switch
        label={t("settings.autostart")}
        note={t("settings.autostartHelp")}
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
    </Row>
  );
}
