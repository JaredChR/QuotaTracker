import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Field, FormError, INPUT, Section } from "../components/console";
import { ManualForm } from "../components/ManualForm";
import { SourceBadge } from "../components/quota";
import { WaitingForBrowser } from "../components/SignIn";
import { StatusLineChange } from "../components/StatusLineChange";
import type { ManualLimit } from "../generated/ManualLimit";
import { addManualAccount, connectLocal, connectWithBrowser, connectWithKey } from "../ipc";
import { type Automatic, connectionOf } from "../model";
import { useCommand } from "../overview";
import { useProviderName } from "./OverviewPage";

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
        <SourceBadge source={isAutomatic(provider) ? "official" : "manual"} />
        <p className="max-w-prose">{t(`add.explain.${provider}`)}</p>
        <Connect key={provider} provider={provider} onAdded={onAdded} />
      </Section>
    </>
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
        <p className="max-w-prose border border-line-strong p-3">{t(`add.notice.${notice}`)}</p>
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
        <Button type="submit" primary disabled={busy || !ready}>
          {t(`add.connect.${connection}`)}
        </Button>
      )}
    </form>
  );
}
