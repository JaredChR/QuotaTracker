import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Section } from "./components/console";
import type { Preferences } from "./generated/Preferences";
import { changeLocale } from "./i18n";
import { setPreferences } from "./ipc";

const THEMES = ["dark", "light", "auto"] as const;
const LANGUAGES = ["auto", "es", "en"] as const;

interface Props {
  preferences: Preferences;
  onChange: (preferences: Preferences) => void;
}

export function Settings({ preferences, onChange }: Props) {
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
      <p role="status" className={result === "failed" ? "text-critical" : "text-muted"}>
        {result !== undefined && t(`settings.${result}`)}
      </p>
    </Section>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <label className="flex max-w-md flex-wrap items-center justify-between gap-2">
      {label}
      <select
        className="min-h-7 border border-line-strong bg-bg px-2 text-text"
        value={value}
        onChange={(event) => {
          const chosen = options.find(([option]) => option === event.target.value);
          if (chosen) onChange(chosen[0]);
        }}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
