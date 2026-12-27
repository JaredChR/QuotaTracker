import { RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import { deleteAccount, recordManual, replaceKey, signInAgain, updateAccount } from "../ipc";
import { automatic, connectionOf, limitsOf } from "../model";
import { useCommand } from "../overview";
import { AccountHistory, useLimits } from "./AccountHistory";
import { ManualForm } from "./ManualForm";
import { PlanRow } from "./PlanForm";
import { ProviderLogo } from "./ProviderLogo";
import { AccountLimits, AccountNote, SourceBadge, SyncProblemText } from "./quota";
import { WaitingForBrowser } from "./SignIn";
import { ToolChanged, useTool } from "./Tool";
import { Button, CARD, Field, Fold, FormError, INPUT, Row, Status, Switch, Tabs } from "./ui";

interface Props {
  account: AccountView;
  now: number;
  syncing: boolean;
  onSync: (id: string) => void;
  onClose: () => void;
  onDeleted: () => void;
}

const VIEWS = ["limits", "history", "manage"] as const;

/** One account next to the list: its limits, its history, and what is rarely needed. */
export function AccountPanel({ account, now, syncing, onSync, onClose, onDeleted }: Props) {
  const { t } = useTranslation();
  const connection = useCommand(account.provider);
  const kind = connectionOf(account.provider);
  const browser = kind === "browser";
  const tool = useTool(browser || kind === "existing" ? account.provider : undefined);
  const { limits, stale } = useLimits(account, now);
  const { id, alias, paused, manual } = account;
  // It is the first thing to do when the connection ended, and a rare one otherwise.
  const ended = account.error === "auth_expired";
  const connect = (browser || kind === "key") && (
    <div className="flex flex-col items-start gap-3">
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
    <section
      aria-labelledby="account-title"
      className="w-105 shrink-0 overflow-y-auto border-l border-line px-6 pb-8 [scrollbar-gutter:stable] max-[859px]:w-full max-[859px]:border-l-0 max-[859px]:has-[#delete-question]:pb-20"
    >
      <header className="flex items-start gap-3 pt-5 pb-4">
        <span className="mt-1">
          <ProviderLogo provider={account.provider} />
        </span>
        <div className="min-w-0 flex-1">
          <h1
            id="account-title"
            tabIndex={-1}
            className="line-clamp-3 font-display text-quota leading-7 font-semibold break-words"
          >
            {alias}
          </h1>
          <AccountNote account={account} now={now} />
        </div>
        {!manual && (
          <Button
            className="w-9 px-0!"
            aria-label={t("sync.action")}
            title={t("sync.action")}
            disabled={syncing || paused}
            onClick={() => {
              onSync(id);
            }}
          >
            <RefreshCw
              aria-hidden="true"
              size={15}
              className={syncing ? "motion-safe:animate-spin" : ""}
            />
          </Button>
        )}
        <Button
          className="w-9 px-0!"
          aria-label={t("account.close")}
          title={`${t("account.close")} (Esc)`}
          onClick={onClose}
        >
          <X aria-hidden="true" size={16} />
        </Button>
      </header>
      <div className="flex flex-col gap-4">
        <Tabs
          label={t("account.views")}
          options={VIEWS.map((view) => [view, t(`account.view.${view}`)])}
          between={
            <>
              {account.error !== null && (
                <div className="flex flex-col items-start gap-3 rounded-lg border border-critical px-4 py-3">
                  <SyncProblemText account={account} />
                  {ended && connect}
                </div>
              )}
              <ToolChanged provider={account.provider} {...tool} />
            </>
          }
        >
          {(view, active) => {
            if (view === "limits")
              return (
                <>
                  <AccountLimits
                    account={account}
                    limits={typeof limits === "object" && !stale ? limits : []}
                    now={now}
                  />
                  {manual && (
                    <Fold title={t("manual.title")}>
                      <Readings account={account} />
                    </Fold>
                  )}
                </>
              );
            if (view === "history")
              return (
                <AccountHistory
                  active={active}
                  limits={limits}
                  stale={stale}
                  account={account}
                  now={now}
                />
              );
            return (
              <div className={CARD}>
                <PlanRow id={id} now={now} />
                <Row>
                  <Rename key={alias} account={account} />
                </Row>
                {!manual && (
                  <Row>
                    <Automatic account={account} />
                  </Row>
                )}
                <Row>
                  <div className="flex items-center justify-between gap-4">
                    <h2>{t("account.source")}</h2>
                    <SourceBadge source={account.source} />
                  </div>
                  <p className="text-xs text-muted">
                    {t(`account.sourceOf.${automatic(account.provider)}`)}
                  </p>
                  {tool.tool !== undefined && (
                    <p className="text-xs break-all text-muted">
                      {t("tool.path", { path: tool.tool.path })}
                    </p>
                  )}
                  {!ended && connect}
                </Row>
                <Row>
                  <Delete account={account} onDeleted={onDeleted} />
                </Row>
              </div>
            );
          }}
        </Tabs>
      </div>
    </section>
  );
}

/** Off is a paused account: it keeps its values and its history. */
function Automatic({ account: { id, alias, paused } }: { account: AccountView }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  return (
    <>
      <Switch
        label={t("account.auto")}
        checked={!paused}
        disabled={busy}
        onChange={(on) => {
          run(() => updateAccount(id, alias, !on));
        }}
      />
      <FormError text={error} />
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
        status={<Status text={saved ? t("settings.saved") : ""} look="good" />}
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
  const changed = alias.trim() !== account.alias;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!changed) return;
        run(() => updateAccount(account.id, alias, account.paused));
      }}
    >
      <Field label={t("account.newName")}>
        <input
          className={`${INPUT} w-full`}
          maxLength={60}
          value={alias}
          onChange={(event) => {
            setAlias(event.target.value);
          }}
        />
      </Field>
      <FormError text={error} />
      {changed && (
        <Button type="submit" className="self-start" disabled={busy}>
          {t("account.rename")}
        </Button>
      )}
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
      <div ref={start}>
        <Button
          look="plain"
          className="-ml-3 text-critical"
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
      className="flex scroll-mb-16 flex-col items-start gap-2 rounded-md border border-critical p-3"
    >
      <p id="delete-question" className="font-semibold">
        {t("delete.question", { name: account.alias })}
      </p>
      <p className="max-w-prose">{body}</p>
      <p className="max-w-prose text-xs text-muted">{t("delete.backups")}</p>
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
