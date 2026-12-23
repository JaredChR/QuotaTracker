import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Field, FIELD, FormError, PageTitle, Section, Status } from "../components/ui";
import { ManualForm } from "../components/ManualForm";
import { PlanSections } from "../components/PlanForm";
import { ProviderLogo } from "../components/ProviderLogo";
import { AccountLimits, AccountNote, SourceBadge } from "../components/quota";
import { WaitingForBrowser } from "../components/SignIn";
import { StatusLineRepair } from "../components/StatusLineChange";
import { Tool } from "../components/Tool";
import type { AccountView } from "../generated/AccountView";
import { deleteAccount, recordManual, replaceKey, signInAgain, updateAccount } from "../ipc";
import { automatic, connectionOf } from "../model";
import { useCommand } from "../overview";
import { limitsOf } from "./AddAccountPage";

interface Props {
  account: AccountView;
  now: number;
  syncing: boolean;
  /** How the last sync ended. */
  status: ReactNode;
  onSync: (id: string) => void;
  onHistory: () => void;
  onBack: () => void;
}

export function AccountPage({ account, now, syncing, status, onSync, onHistory, onBack }: Props) {
  const { t } = useTranslation();
  const command = useCommand();
  const connection = useCommand(account.provider);
  const kind = connectionOf(account.provider);
  const browser = kind === "browser";
  const { id, alias, paused, manual } = account;
  // It is the first thing to do when the connection ended, and a rare one otherwise.
  const ended = account.error === "auth_expired";
  const connect = (browser || kind === "key") && (
    <div className="flex flex-col items-start gap-3.5">
      <Button
        look={ended ? "primary" : undefined}
        disabled={connection.busy}
        onClick={() => {
          connection.run(() => (browser ? signInAgain(id) : replaceKey(id)));
        }}
      >
        {t(browser ? "account.signInAgain" : "account.replaceKey")}
      </Button>
      {browser && connection.busy && <WaitingForBrowser />}
      <FormError text={connection.error} />
    </div>
  );
  return (
    <>
      <PageTitle
        title={alias}
        logo={<ProviderLogo provider={account.provider} />}
        note={<AccountNote account={account} now={now} />}
        back={{ label: t("account.back"), run: onBack }}
      >
        {status}
        {account.windows.length > 0 && <Button onClick={onHistory}>{t("account.history")}</Button>}
        {!manual && kind !== "status_line" && (
          <Button
            look={ended ? undefined : "primary"}
            disabled={syncing || paused}
            onClick={() => {
              onSync(id);
            }}
          >
            <RefreshCw aria-hidden="true" size={15} />
            {t("sync.action")}
          </Button>
        )}
      </PageTitle>
      {ended && connect}
      <AccountLimits account={account} now={now} />
      <Section title={t("account.source")}>
        <SourceBadge source={account.source} />
        <p className="max-w-prose text-muted">
          {t(`account.sourceOf.${automatic(account.provider)}`)}
        </p>
        {(browser || kind === "existing") && <Tool provider={account.provider} />}
        {kind === "status_line" && <StatusLineRepair />}
        <div className="flex flex-wrap items-start gap-3 empty:hidden">
          {!manual && (
            <Button
              disabled={command.busy}
              onClick={() => {
                command.run(() => updateAccount(id, alias, !paused));
              }}
            >
              {t(paused ? "account.resume" : "account.pause")}
            </Button>
          )}
          {!ended && connect}
        </div>
        <FormError text={command.error} />
      </Section>
      {manual && (
        <Section title={t("manual.title")}>
          <Readings account={account} />
        </Section>
      )}
      <PlanSections id={id} />
      <Section title={t("account.name")}>
        <Rename key={alias} account={account} />
      </Section>
      <Section title={t("delete.title")}>
        <Delete account={account} onDeleted={onBack} />
      </Section>
    </>
  );
}

function Readings({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [saved, setSaved] = useState(false);
  return (
    <>
      <ManualForm
        limits={limitsOf(account.provider)}
        windows={account.windows}
        busy={busy}
        error={error}
        submit={t("manual.save")}
        status={<Status text={saved ? t("settings.saved") : ""} good />}
        onSubmit={(values) => {
          setSaved(false);
          run(
            () => recordManual(account.id, values),
            () => {
              setSaved(true);
            },
          );
        }}
      />
    </>
  );
}

function Rename({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [alias, setAlias] = useState(account.alias);
  return (
    <form
      className="flex flex-col items-start gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => updateAccount(account.id, alias, account.paused));
      }}
    >
      <Field label={t("account.newName")}>
        <input
          className={FIELD}
          maxLength={60}
          value={alias}
          onChange={(event) => {
            setAlias(event.target.value);
          }}
        />
      </Field>
      <FormError text={error} />
      <Button type="submit" disabled={busy || alias.trim() === account.alias}>
        {t("account.rename")}
      </Button>
    </form>
  );
}

function Delete({ account, onDeleted }: { account: AccountView; onDeleted: () => void }) {
  const { t } = useTranslation();
  const { busy, code, error, run } = useCommand(account.provider);
  const [asking, setAsking] = useState(false);
  const question = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLDivElement>(null);
  const asked = useRef(false);

  // The button that was pressed disappears, so the focus goes to what replaces it.
  useEffect(() => {
    if (asking) {
      question.current?.querySelector<HTMLElement>("[data-cancel]")?.focus();
      question.current?.scrollIntoView({ block: "nearest" });
    } else if (asked.current) start.current?.querySelector("button")?.focus();
    asked.current = asking;
  }, [asking]);

  const body = t(`delete.about.${automatic(account.provider)}`);
  if (!asking)
    return (
      <div ref={start} className="flex flex-col items-start gap-2">
        <p className="max-w-prose text-muted">{body}</p>
        <Button
          onClick={() => {
            setAsking(true);
          }}
        >
          {t("delete.action")}
        </Button>
      </div>
    );
  return (
    <div
      ref={question}
      role="group"
      aria-labelledby="delete-question"
      className="flex flex-col items-start gap-2 rounded-md border border-critical p-3"
    >
      <p id="delete-question" className="font-semibold">
        {t("delete.question", { name: account.alias })}
      </p>
      <p className="max-w-prose">{body}</p>
      <FormError text={error} />
      <div className="flex flex-wrap gap-2">
        <Button
          data-cancel
          onClick={() => {
            setAsking(false);
          }}
        >
          {t("delete.cancel")}
        </Button>
        <Button
          className="text-critical"
          disabled={busy}
          onClick={() => {
            run(() => deleteAccount(account.id, code === "session_open"), onDeleted);
          }}
        >
          {t(code === "session_open" ? "delete.anyway" : "delete.confirm")}
        </Button>
      </div>
    </div>
  );
}
