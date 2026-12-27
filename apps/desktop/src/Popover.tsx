import { RefreshCw } from "lucide-react";
import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";

import { Mark } from "./components/Mark";
import { ProviderLogo } from "./components/ProviderLogo";
import {
  DecidingLimit,
  QuotaBar,
  QuotaText,
  ResetCell,
  RowNotes,
  useProviderName,
  useResetHint,
} from "./components/quota";
import {
  Button,
  EmptyState,
  ErrorState,
  Status,
  WHOLE_ROW,
  moveInList,
  revealRow,
} from "./components/ui";
import type { AccountView } from "./generated/AccountView";
import { hidePopover, openDashboard } from "./ipc";
import { byProvider, decidingWindow } from "./model";
import { useMonitoring, useOverview, useSync } from "./overview";
import { useNow } from "./time";

/** The small window next to the tray icon: one line for each account, with its tightest limit. */
export function Popover() {
  const { t } = useTranslation();
  const now = useNow();
  const { overview, failed } = useOverview(now);
  const accounts = overview?.accounts ?? [];
  const { syncing, status, sync } = useSync(accounts);
  const monitoring = useMonitoring(overview?.paused);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") void hidePopover();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="flex h-screen flex-col border border-line">
      <header className="flex min-h-13 items-center justify-between border-b border-line px-3.5">
        <h1 className="flex items-center gap-2 text-sm font-semibold">
          <Mark />
          {t("app.name")}
        </h1>
        {overview !== undefined && overview.accounts.some(({ manual }) => !manual) && (
          <Button
            look="plain"
            className="-mr-3"
            disabled={syncing.size > 0}
            onClick={() => {
              sync();
            }}
          >
            <RefreshCw
              aria-hidden="true"
              size={14}
              className={syncing.size > 0 ? "motion-safe:animate-spin" : ""}
            />
            {t("sync.action")}
          </Button>
        )}
      </header>
      <main className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {failed && !overview && (
          <div className="p-3.5">
            <ErrorState title={t("load.failedTitle")} body={t("load.openForMore")} />
          </div>
        )}
        {overview === undefined && !failed && (
          <p role="status" className="px-3.5">
            {t("load.loading")}
          </p>
        )}
        {overview?.accounts.length === 0 && (
          <div className="px-3.5 py-1.5">
            <EmptyState title={t("empty.title")} body={t("empty.body")} />
          </div>
        )}
        <ul className="@container">
          {byProvider(accounts).map((account) => (
            <Line key={account.id} account={account} now={now} />
          ))}
        </ul>
      </main>
      <div className="border-t border-line px-3.5 py-2 has-[span:empty]:hidden">
        <Status
          {...(monitoring.error || (failed && overview)
            ? { text: monitoring.error ?? t("load.cached"), stays: true, look: "bad" as const }
            : status)}
          fallback={overview?.paused ? t("monitoring.paused") : ""}
        />
      </div>
      <footer className="flex min-h-13 items-center justify-between border-t border-line bg-side px-3.5">
        <Button onClick={() => void openDashboard(null)}>{t("tray.open")}</Button>
        {overview !== undefined && (
          <Button
            look="plain"
            className="-mr-3"
            disabled={monitoring.busy}
            onClick={monitoring.toggle}
          >
            {t(overview.paused ? "monitoring.resumeShort" : "monitoring.pauseShort")}
          </Button>
        )}
      </footer>
    </div>
  );
}

function Line({ account, now }: { account: AccountView; now: number }) {
  const id = useId();
  const nameOf = useProviderName();
  const hintOf = useResetHint(now);
  const quota = decidingWindow(account);
  const hint = hintOf(quota);
  return (
    <li className="relative flex flex-col gap-1 border-b border-line py-2.5 pr-0.5 pl-3.5 last:border-b-0 focus-within:bg-card hover:bg-card">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5">
          <ProviderLogo provider={account.provider} size="small" />
          <button
            type="button"
            // A long name is cut, so it is here too.
            title={hint === undefined ? account.alias : `${account.alias}\n${hint}`}
            data-account={account.id}
            aria-describedby={`${id}-limit ${id}-amount ${id}-reset ${id}-notes`}
            className={`min-w-0 truncate text-left font-semibold ${WHOLE_ROW}`}
            onClick={() => void openDashboard(account.id)}
            onKeyDown={moveInList}
            onFocus={revealRow}
          >
            <span className="sr-only">{`${nameOf(account.provider)} `}</span>
            {account.alias}
          </button>
        </span>
        <span id={`${id}-amount`} className="flex">
          <QuotaText left={account.summary.left} large />
        </span>
      </div>
      <QuotaBar left={account.summary.left} />
      <div
        hidden={!quota}
        className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted [[hidden]]:hidden"
      >
        <span id={`${id}-limit`} className="text-text">
          <DecidingLimit quota={quota} incomplete={account.summary.incomplete} />
        </span>
        <span id={`${id}-reset`}>{quota && <ResetCell quota={quota} now={now} />}</span>
      </div>
      <RowNotes id={`${id}-notes`} account={account} now={now} />
    </li>
  );
}
