import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Field, FormError, INPUT, Section } from "../components/ui";
import { ManualForm } from "../components/ManualForm";
import { ProviderLogo } from "../components/ProviderLogo";
import { SourceBadge, useProviderName } from "../components/quota";
import { WaitingForBrowser } from "../components/SignIn";
import { StatusLineChange } from "../components/StatusLineChange";
import type { ManualLimit } from "../generated/ManualLimit";
import { addManualAccount, connectLocal, connectWithBrowser, connectWithKey } from "../ipc";
import { type Automatic, connectionOf } from "../model";
import { useCommand } from "../overview";

const PROVIDERS = [
  "anthropic-claude",
  "openai-codex",
  "github-copilot",
  "google-antigravity",
  "opencode-go",
  "gemini-web",
  "manual",
] as const;
type Provider = (typeof PROVIDERS)[number];

/** Providers with something to know before connecting. */
const WITH_NOTICE = ["openai-codex", "github-copilot", "google-antigravity"] as const;

const CONNECT = {
  key: connectWithKey,
  browser: connectWithBrowser,
  existing: connectLocal,
  status_line: connectLocal,
};

const isAutomatic = (provider: Provider): provider is Automatic =>
  connectionOf(provider) !== "manual";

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
          <Button look="plain" className="-ml-3" onClick={onCancel}>
            <ArrowLeft aria-hidden="true" size={15} />
            {t("add.cancel")}
          </Button>
        </div>
        <Section title={t("add.chooseProvider")} bare>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
            {PROVIDERS.map((name) => (
              <li
                key={name}
                className="relative flex gap-3.5 rounded-xl border border-line bg-card p-4 focus-within:border-line-strong hover:border-line-strong"
              >
                <ProviderLogo provider={name} />
                <div className="min-w-0">
                  <button
                    type="button"
                    aria-describedby={`about-${name}`}
                    className="cursor-pointer text-left font-semibold after:absolute after:inset-0 after:rounded-xl"
                    onClick={() => {
                      setProvider(name);
                    }}
                  >
                    {nameOf(name)}
                  </button>
                  <p id={`about-${name}`} className="mt-0.5 text-[13px] text-muted">
                    {t(`add.about.${name}`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      </>
    );
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <Button
          look="plain"
          className="-ml-3"
          onClick={() => {
            setProvider(undefined);
          }}
        >
          <ArrowLeft aria-hidden="true" size={15} />
          {t("add.back")}
        </Button>
      </div>
      <Section title={nameOf(provider)}>
        <div className="flex items-center gap-3">
          <ProviderLogo provider={provider} />
          <SourceBadge source={isAutomatic(provider) ? "official" : "manual"} />
        </div>
        <p className="max-w-prose">{t(`add.explain.${provider}`)}</p>
        <Connect key={provider} provider={provider} onAdded={onAdded} />
      </Section>
    </div>
  );
}

function Connect({ provider, onAdded }: { provider: Provider; onAdded: (id: string) => void }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand(provider);
  const [alias, setAlias] = useState("");
  const [ready, setReady] = useState(connectionOf(provider) !== "status_line");
  const onReady = useCallback(() => {
    setReady(true);
  }, []);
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
  if (!isAutomatic(provider))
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
  const connection = connectionOf(provider);
  if (connection === "manual") return null;
  const notice = WITH_NOTICE.find((name) => name === provider);
  return (
    <form
      className="flex flex-col items-start gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const connect = CONNECT[connection];
        run(() => connect(provider, alias), onAdded);
      }}
    >
      {name}
      {notice !== undefined && (
        <p className="max-w-prose rounded-lg border border-line bg-bg p-3">
          {t(`add.notice.${notice}`)}
        </p>
      )}
      {connection === "status_line" && <StatusLineChange onReady={onReady} />}
      <p className="max-w-prose text-muted">{t(`add.help.${provider}`)}</p>
      <FormError text={error} />
      {connection !== "browser" && (
        <p role="status" className="text-muted empty:hidden">
          {busy && t(connection === "key" ? "add.waiting" : "add.connecting")}
        </p>
      )}
      {connection === "browser" && busy ? (
        <WaitingForBrowser />
      ) : (
        <Button type="submit" look="primary" disabled={busy || !ready}>
          {t(`add.connect.${connection}`)}
        </Button>
      )}
    </form>
  );
}
