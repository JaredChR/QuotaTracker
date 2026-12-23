import { RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Mark } from "./components/Mark";
import { ProviderLogo } from "./components/ProviderLogo";
import { QuotaBar, QuotaText, ResetCountdown, useProviderName } from "./components/quota";
import { Button, EmptyState, ErrorState } from "./components/ui";
import type { AccountView } from "./generated/AccountView";
import { hidePopover, openDashboard, setMonitoringPaused } from "./ipc";
import { type Status, byReturn, statusOf } from "./model";
import { useOverview, useSync } from "./overview";
import { DecidingWindow } from "./pages/OverviewPage";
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
    <div className="flex h-screen flex-col border border-line">
      <header className="flex min-h-13 items-center justify-between border-b border-line px-3.5">
        <h1 className="flex items-center gap-2 text-sm font-semibold">
          <Mark />
          {t("app.name")}
        </h1>
        {overview !== undefined && overview.accounts.some(({ manual }) => !manual) && (
          <Button
            look="plain"
            disabled={syncing}
            onClick={() => {
              sync();
            }}
          >
            <RefreshCw aria-hidden="true" size={14} />
            {t("sync.action")}
          </Button>
        )}
      </header>
      <main className="relative min-h-0 flex-1 overflow-y-auto py-2">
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
          {inOrder(overview?.accounts ?? []).map((account) => (
            <Line key={account.id} account={account} now={now} />
          ))}
        </ul>
      </main>
      <p role="status" className="px-3.5 py-1 text-xs text-muted empty:hidden">
        {message || (overview?.paused === true && t("monitoring.paused"))}
      </p>
      <footer className="flex min-h-13 items-center justify-between border-t border-line bg-side px-3">
        <Button look="primary" onClick={() => void openDashboard()}>
          {t("tray.open")}
        </Button>
        {overview !== undefined && (
          <Button
            look="plain"
            onClick={() => void setMonitoringPaused(!overview.paused).catch(() => undefined)}
          >
            {t(overview.paused ? "monitoring.resumeShort" : "monitoring.pauseShort")}
          </Button>
        )}
      </footer>
    </div>
  );
}

/** What can be used goes first, and then what comes back soonest. */
function inOrder(accounts: AccountView[]): AccountView[] {
  const statuses: Status[] = ["available", "low", "exhausted", "unknown"];
  return statuses.flatMap((status) => {
    const list = accounts.filter(({ summary }) => statusOf(summary.left) === status);
    return status === "exhausted" ? list.sort(byReturn) : list;
  });
}

function Line({ account, now }: { account: AccountView; now: number }) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  const { summary } = account;
  const quota = account.windows.find(({ id }) => id === summary.window);
  return (
    <li className="flex gap-3 px-3.5 py-2.5 leading-snug">
      <ProviderLogo provider={account.provider} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex justify-between gap-3">
          <span className="min-w-0 truncate" title={account.alias}>
            <span className="sr-only">{`${nameOf(account.provider)} `}</span>
            <strong className="font-semibold">{account.alias}</strong>
          </span>
          <QuotaText left={summary.left} />
        </div>
        <QuotaBar left={summary.left} />
        <div className="flex justify-between gap-3 text-xs text-muted">
          {account.error !== null ? (
            <span className="text-critical">{t(`problem.${account.error}`)}</span>
          ) : quota === undefined ? (
            <span className="inline-block first-letter:uppercase">
              {t(account.freshness === "expired" ? "fresh.expired" : "account.noData")}
            </span>
          ) : (
            <>
              <span className={account.freshness === "stale" ? "text-warn" : ""}>
                <DecidingWindow account={account} />
                {account.freshness === "stale" && `, ${t("fresh.old")}`}
              </span>
              <span className="inline-block shrink-0 first-letter:uppercase">
                <ResetCountdown quota={quota} now={now} />
              </span>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
