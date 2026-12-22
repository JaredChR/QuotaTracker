import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button, EmptyState, ErrorState, Prompt } from "./components/console";
import { QuotaBar, QuotaText, ResetCountdown } from "./components/quota";
import type { AccountView } from "./generated/AccountView";
import { hidePopover, openDashboard, setMonitoringPaused } from "./ipc";
import { useOverview, useSync } from "./overview";
import { DecidingWindow, useProviderName } from "./pages/OverviewPage";
import { useNow } from "./time";

/** The small window next to the tray icon: one line for each account, with its tightest limit. */
export function Popover() {
  const { t } = useTranslation();
  const now = useNow();
  const { overview, failed } = useOverview(now);
  const { syncing, message, sync } = useSync();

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
    <div className="flex h-screen flex-col border border-line-strong">
      <header className="flex min-h-11 items-center justify-between border-b border-line px-3.5">
        <Prompt />
        {overview !== undefined && overview.accounts.some(({ manual }) => !manual) && (
          <Button
            disabled={syncing}
            onClick={() => {
              sync();
            }}
          >
            {t("sync.action")}
          </Button>
        )}
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto py-2">
        {failed && (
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
        <ul>
          {overview?.accounts.map((account) => (
            <Line key={account.id} account={account} now={now} />
          ))}
        </ul>
      </main>
      <p role="status" className="px-3.5 text-xs text-muted">
        {message || (overview?.paused === true && t("monitoring.paused"))}
      </p>
      <footer className="flex min-h-10 items-center justify-between bg-raised px-2">
        <Button primary onClick={() => void openDashboard()}>
          {t("tray.open")}
        </Button>
        {overview !== undefined && (
          <Button onClick={() => void setMonitoringPaused(!overview.paused).catch(() => undefined)}>
            {t(overview.paused ? "monitoring.resumeShort" : "monitoring.pauseShort")}
          </Button>
        )}
      </footer>
    </div>
  );
}

function Line({ account, now }: { account: AccountView; now: number }) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  const { summary } = account;
  const quota = account.windows.find(({ id }) => id === summary.window);
  return (
    <li className="flex flex-col gap-1 px-3.5 py-1.5 leading-snug">
      <div className="flex justify-between gap-3">
        <span className="min-w-0 truncate" title={account.alias}>
          <span className="text-muted">{`${nameOf(account.provider)}/`}</span>
          <strong className="font-semibold">{account.alias}</strong>
        </span>
        <QuotaText left={summary.left} />
      </div>
      <QuotaBar left={summary.left} />
      <div className="flex justify-between gap-3 text-xs text-muted">
        {account.error !== null ? (
          <span className="text-critical">{t(`problem.${account.error}`)}</span>
        ) : quota === undefined ? (
          <span>{t(account.freshness === "expired" ? "fresh.expired" : "account.noData")}</span>
        ) : (
          <>
            <span className={account.freshness === "stale" ? "text-warn" : ""}>
              <DecidingWindow account={account} />
              {account.freshness === "stale" && ` · ${t("fresh.old")}`}
            </span>
            <ResetCountdown quota={quota} now={now} />
          </>
        )}
      </div>
    </li>
  );
}
