import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Field, FormError, INPUT, Section } from "../components/console";
import { ManualForm } from "../components/ManualForm";
import { SourceBadge } from "../components/quota";
import type { ManualLimit } from "../generated/ManualLimit";
import { addManualAccount, connectWithKey } from "../ipc";
import { useCommand } from "../overview";
import { useProviderName } from "./OverviewPage";

const PROVIDERS = ["opencode-go", "gemini-web", "manual"] as const;
type Provider = (typeof PROVIDERS)[number];

/** Limits to type for a manual provider. */
export function limitsOf(provider: string): ManualLimit[] {
  return provider === "gemini-web" ? ["five_hours", "weekly"] : ["five_hours", "weekly", "monthly"];
}

interface Props {
  onAdded: (id: string) => void;
  onCancel: () => void;
}

/** First the provider, then what it shows, the name and the connection. */
export function AddAccountPage({ onAdded, onCancel }: Props) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  const [provider, setProvider] = useState<Provider>();
  if (provider === undefined)
    return (
      <>
        <div>
          <Button onClick={onCancel}>{t("add.cancel")}</Button>
        </div>
        <Section title={t("add.chooseProvider")}>
          <ul className="flex flex-col items-start gap-3">
            {PROVIDERS.map((name) => (
              <li key={name}>
                <Button
                  primary
                  aria-describedby={`about-${name}`}
                  onClick={() => {
                    setProvider(name);
                  }}
                >
                  {nameOf(name)}
                </Button>
                <p id={`about-${name}`} className="px-1.5 text-muted">
                  {t(`add.about.${name}`)}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      </>
    );
  return (
    <>
      <div>
        <Button
          onClick={() => {
            setProvider(undefined);
          }}
        >
          {t("add.back")}
        </Button>
      </div>
      <Section title={nameOf(provider)}>
        <SourceBadge source={provider === "opencode-go" ? "official" : "manual"} />
        <p className="max-w-prose">{t(`add.explain.${provider}`)}</p>
        <Connect key={provider} provider={provider} onAdded={onAdded} />
      </Section>
    </>
  );
}

function Connect({ provider, onAdded }: { provider: Provider; onAdded: (id: string) => void }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [alias, setAlias] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // The button that was pressed disappears.
  useEffect(() => {
    field.current?.focus();
  }, []);
  const name = (
    <Field label={t(provider === "manual" ? "add.nameOther" : "add.name")}>
      <input
        ref={field}
        className={INPUT}
        maxLength={60}
        value={alias}
        onChange={(event) => {
          setAlias(event.target.value);
        }}
      />
    </Field>
  );
  if (provider !== "opencode-go")
    return (
      <>
        {name}
        <ManualForm
          limits={limitsOf(provider)}
          busy={busy}
          error={error}
          submit={t("add.save")}
          onSubmit={(values) => {
            run(() => addManualAccount(provider, alias, values), onAdded);
          }}
        />
      </>
    );
  return (
    <form
      className="flex flex-col items-start gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => connectWithKey(provider, alias), onAdded);
      }}
    >
      {name}
      <p className="max-w-prose text-muted">{t("add.keyHelp")}</p>
      <FormError text={error} />
      <p role="status" className="text-muted empty:hidden">
        {busy && t("add.waiting")}
      </p>
      <Button type="submit" primary disabled={busy}>
        {t("add.enterKey")}
      </Button>
    </form>
  );
}
