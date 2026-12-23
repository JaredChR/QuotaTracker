import { RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { useAdvisor, useAnswer } from "./components/Advisor";
import { Eye } from "./components/Eye";
import { Mark } from "./components/Mark";
import { ProviderLogo } from "./components/ProviderLogo";
import {
  FreshnessBadge,
  QuotaBar,
  QuotaText,
  ResetCountdown,
  useProviderName,
} from "./components/quota";
import { Button, EmptyState, ErrorState, Status, WHOLE_ROW } from "./components/ui";
import type { AccountView } from "./generated/AccountView";
import { hidePopover, openDashboard, setMonitoringPaused } from "./ipc";
import { inOrder, isWaiting } from "./model";
import { useOverview, useSync } from "./overview";
import { DecidingWindow } from "./pages/OverviewPage";
import { useNow } from "./time";

/** The small window next to the tray icon: the account to use now, and one line for each account, with its tightest limit. */
export function Popover() {
  const { t } = useTranslation();
  const now = useNow();
  const { overview, failed } = useOverview(now);
  const { syncing, message, good, stays, sync } = useSync();
  const advisor = useAdvisor(overview);
  const accounts = overview?.accounts ?? [];
  const answer = useAnswer(accounts, advisor, now);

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
      <main className="relative min-h-0 flex-1 overflow-y-auto py-2 [scrollbar-gutter:stable]">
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
        {answer !== undefined && accounts.length > 0 && (
          <div className="px-3.5 pt-1.5 pb-3">
            <h2 className="font-display text-lg leading-tight font-semibold">{answer.title}</h2>
            <p className="mt-0.5 inline-block text-muted first-letter:uppercase empty:hidden">
              {answer.note}
            </p>
          </div>
        )}
        <ul className="border-t border-line empty:hidden">
          {inOrder(accounts, advisor.advice?.best[0]?.account).map((account) => (
            <Line key={account.id} account={account} now={now} />
          ))}
        </ul>
      </main>
      <div className="border-t border-line px-3.5 py-2 has-[span:empty]:hidden">
        <Status
          text={message || (overview?.paused === true ? t("monitoring.paused") : "")}
          good={good}
          stays={message === "" || stays}
        />
      </div>
      <footer className="flex min-h-13 items-center justify-between border-t border-line bg-side px-3.5">
        <Button onClick={() => void openDashboard(null)}>{t("tray.open")}</Button>
        {overview !== undefined && (
          <Button
            look="plain"
            className="-mr-3"
            onClick={() => void setMonitoringPaused(!overview.paused).catch(() => undefined)}
          >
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
  const { summary, freshness } = account;
  const quota = account.windows.find(({ id }) => id === summary.window);
  const old = freshness === "stale" || freshness === "expired";
  return (
    <li className="relative flex items-center gap-3 py-2.5 pr-0.5 pl-3.5 leading-snug focus-within:bg-card hover:bg-card">
      <Eye left={summary.left} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <ProviderLogo provider={account.provider} size="small" />
            <button
              type="button"
              title={account.alias}
              className={`min-w-0 truncate text-left font-semibold ${WHOLE_ROW}`}
              onClick={() => void openDashboard(account.id)}
            >
              <span className="sr-only">{`${nameOf(account.provider)} `}</span>
              {account.alias}
            </button>
          </span>
          <QuotaText left={summary.left} />
        </div>
        <QuotaBar left={summary.left} />
        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted">
          {quota === undefined ? (
            <span className="inline-block first-letter:uppercase">
              {t(
                freshness === "expired"
                  ? "fresh.expired"
                  : isWaiting(account)
                    ? "account.waiting"
                    : "account.noData",
              )}
            </span>
          ) : (
            <>
              <span>
                <DecidingWindow account={account} />
              </span>
              <span className="inline-block shrink-0 first-letter:uppercase">
                <ResetCountdown quota={quota} now={now} />
              </span>
            </>
          )}
        </div>
        {/* A problem never hides the last values, and says how old they are. */}
        {(account.error !== null || old) && (
          <div className="flex flex-wrap justify-between gap-x-3 text-xs">
            {account.error !== null && (
              <span className="text-critical">{t(`problem.${account.error}`)}</span>
            )}
            {quota !== undefined && (
              <FreshnessBadge freshness={freshness} observedAt={account.observedAt} now={now} />
            )}
          </div>
        )}
      </div>
    </li>
  );
}
