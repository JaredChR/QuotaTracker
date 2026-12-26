import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  addManualAccount,
  cancelSignIn,
  connectLocal,
  connectWithBrowser,
  connectWithKey,
} from "../ipc";
import { type Automatic, connectionOf, limitsOf } from "../model";
import { useCommand } from "../overview";
import { ManualForm } from "./ManualForm";
import { ProviderLogo } from "./ProviderLogo";
import { useProviderName } from "./quota";
import { WaitingForBrowser } from "./SignIn";
import { Button, FIELD, Field, Fold, FormError, WHOLE_ROW } from "./ui";

/** What Argos reads by itself, and what the user writes. */
const PROVIDERS = {
  automatic: [
    "anthropic-claude",
    "openai-codex",
    "github-copilot",
    "google-antigravity",
    "opencode-go",
  ],
  manual: ["gemini-web", "manual"],
} as const;
const GROUPS = ["automatic", "manual"] as const;
type Provider = (typeof PROVIDERS)[(typeof GROUPS)[number]][number];

/** Providers with something to know before connecting. It is always in sight. */
const WITH_NOTICE = [
  "anthropic-claude",
  "openai-codex",
  "github-copilot",
  "google-antigravity",
] as const;

const CONNECT = {
  key: connectWithKey,
  browser: connectWithBrowser,
  existing: connectLocal,
};

const isAutomatic = (provider: Provider): provider is Automatic =>
  connectionOf(provider) !== "manual";

interface Props {
  onAdded: (id: string) => void;
  onClose: () => void;
}

/** Two steps over the page: the provider, then the name and the connection. */
export function AddAccount({ onAdded, onClose }: Props) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [provider, setProvider] = useState<Provider>();
  const command = useCommand(provider);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  // The button that was pressed disappears. The second step puts the focus on its first field.
  useEffect(() => {
    if (provider === undefined) title.current?.focus();
  }, [provider]);
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      aria-labelledby="add-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-120 max-w-[calc(100vw-32px)] overflow-y-auto rounded-lg border border-line-strong bg-bg px-5 pb-5 text-text shadow-xl backdrop:bg-black/50"
      onClose={() => {
        // Nobody would see how it ends.
        if (command.busy && provider !== undefined && connectionOf(provider) === "browser")
          void cancelSignIn().catch(() => undefined);
        onClose();
      }}
    >
      {/* Not a `header`, which would be a second banner of the page. */}
      <div className="sticky top-0 z-20 -mx-5 flex items-center gap-3 bg-bg px-5 py-4">
        {provider !== undefined && (
          <>
            <Button
              look="plain"
              className="-ml-2 w-9 px-0!"
              aria-label={t("add.back")}
              title={t("add.back")}
              disabled={command.busy}
              onClick={() => {
                command.clear();
                setProvider(undefined);
              }}
            >
              <ArrowLeft aria-hidden="true" size={16} />
            </Button>
            <ProviderLogo provider={provider} />
          </>
        )}
        <h1
          ref={title}
          id="add-title"
          tabIndex={-1}
          className="min-w-0 flex-1 font-display text-quota leading-7 font-semibold"
        >
          {provider === undefined ? t("nav.add") : nameOf(provider)}
        </h1>
        <Button
          look="plain"
          className="-mr-2 w-9 px-0!"
          aria-label={t("add.close")}
          title={`${t("add.close")} (Esc)`}
          onClick={close}
        >
          <X aria-hidden="true" size={16} />
        </Button>
      </div>
      {provider === undefined ? (
        <div className="flex flex-col gap-4">
          {GROUPS.map((group) => (
            <section key={group} aria-labelledby={`add-${group}`} className="flex flex-col gap-1.5">
              <h2 id={`add-${group}`} className="text-xs text-muted">
                {t(`add.${group}`)}
              </h2>
              <ul className="overflow-hidden rounded-lg border border-line bg-side">
                {PROVIDERS[group].map((name) => (
                  <li
                    key={name}
                    className="relative flex min-h-12 items-center gap-3 border-b border-line px-4 last:border-b-0 focus-within:bg-raised hover:bg-raised"
                  >
                    <ProviderLogo provider={name} />
                    <button
                      type="button"
                      className={`flex-1 text-left text-name font-semibold ${WHOLE_ROW}`}
                      onClick={() => {
                        setProvider(name);
                      }}
                    >
                      {nameOf(name)}
                    </button>
                    <ChevronRight aria-hidden="true" size={16} className="text-muted" />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <Connect
          provider={provider}
          command={command}
          onAdded={(id) => {
            // Closed first, so that the open account decides where the focus goes.
            close();
            onAdded(id);
          }}
          onCancel={close}
        />
      )}
    </dialog>
  );
}

function Connect({
  provider,
  command: { busy, error, run },
  onAdded,
  onCancel,
}: {
  provider: Provider;
  command: ReturnType<typeof useCommand>;
  onAdded: (id: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [alias, setAlias] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);
  const name = (
    <Field label={t(provider === "manual" ? "add.nameOther" : "account.newName")}>
      <input
        ref={field}
        className={FIELD}
        maxLength={60}
        value={alias}
        onChange={(event) => {
          setAlias(event.target.value);
        }}
      />
    </Field>
  );
  const help = <p className="text-muted">{t(`add.help.${provider}`)}</p>;
  if (!isAutomatic(provider))
    return (
      <div className="flex flex-col gap-4">
        {help}
        {name}
        <ManualForm
          limits={limitsOf(provider)}
          busy={busy}
          error={error}
          submit={t("nav.add")}
          onSubmit={(values) => {
            run(() => addManualAccount(provider, alias, values), onAdded);
          }}
          onCancel={onCancel}
        />
      </div>
    );
  const connection = connectionOf(provider);
  if (connection === "manual") return null;
  const notice = WITH_NOTICE.find((name) => name === provider);
  return (
    <form
      className="flex flex-col gap-3.5 pt-1"
      onSubmit={(event) => {
        event.preventDefault();
        const connect = CONNECT[connection];
        run(() => connect(provider, alias), onAdded);
      }}
    >
      {name}
      {help}
      {notice !== undefined && (
        <p className="rounded-md border border-line bg-card p-3">{t(`add.notice.${notice}`)}</p>
      )}
      <Fold title={t("add.how")}>
        <p className="text-muted">{t(`add.explain.${provider}`)}</p>
      </Fold>
      <FormError text={error} />
      {connection !== "browser" && (
        <p role="status" className="text-muted empty:hidden">
          {busy && t(connection === "key" ? "add.waiting" : "add.connecting")}
        </p>
      )}
      {connection === "browser" && busy ? (
        <WaitingForBrowser />
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onCancel}>{t("add.cancel")}</Button>
          <Button type="submit" look="primary" disabled={busy}>
            {t(`add.connect.${connection}`)}
          </Button>
        </div>
      )}
    </form>
  );
}
