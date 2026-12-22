import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, ErrorState, FormError, Prompt } from "./components/console";
import { type Action, Palette } from "./components/Palette";
import { UpdateNotice, useUpdates } from "./components/Updates";
import type { AppInfo } from "./generated/AppInfo";
import type { Overview } from "./generated/Overview";
import type { Preferences } from "./generated/Preferences";
import { getAppInfo, repairStorage, setMonitoringPaused } from "./ipc";
import { levelOf } from "./model";
import { useCommand, useOverview, useSync } from "./overview";
import { AccountPage } from "./pages/AccountPage";
import { AccountsPage } from "./pages/AccountsPage";
import { AddAccountPage } from "./pages/AddAccountPage";
import { InsightsPage } from "./pages/InsightsPage";
import { OverviewPage, useProviderName } from "./pages/OverviewPage";
import { Settings } from "./Settings";
import { formatMoment, useNow } from "./time";

const TABS = ["overview", "accounts", "insights", "settings"] as const;
type Page = { name: (typeof TABS)[number] | "add" } | { name: "account"; id: string };

/** The main window. */
export function App({ initial }: { initial: Preferences }) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  const now = useNow();
  const [page, setPage] = useState<Page>({ name: "overview" });
  const [preferences, setPreferences] = useState(initial);
  const [palette, setPalette] = useState(false);
  const info = useAppInfo();
  const updates = useUpdates();
  const { overview, failed } = useOverview(now);
  const { syncing, message, sync } = useSync();
  const header = useRef<HTMLElement>(null);
  const ready = overview !== undefined;

  const go = useCallback((next: Page) => {
    setPage(next);
    // Tells screen readers where they are, as a page load would. A form can take the focus after this.
    header.current?.querySelector("h1")?.focus();
  }, []);
  const open = (id: string) => {
    go({ name: "account", id });
  };
  const add = () => {
    go({ name: "add" });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const tab = TABS[Number(key) - 1];
      if (tab !== undefined) go({ name: tab });
      // Without data these do nothing, but the browser must not reload the page or open a window.
      else if (key === "r") {
        if (ready) sync();
      } else if (key === "n") {
        if (ready) go({ name: "add" });
      } else if (key === "k") setPalette(true);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [go, ready, sync]);

  const account =
    page.name === "account" ? overview?.accounts.find(({ id }) => id === page.id) : undefined;
  const title = account?.alias ?? t(`nav.${page.name === "account" ? "accounts" : page.name}`);
  const actions: Action[] = [
    ...TABS.map((name) => ({
      id: name,
      label: t("palette.go", { page: t(`nav.${name}`) }),
      run: () => {
        go({ name });
      },
    })),
    ...(overview === undefined
      ? []
      : [
          {
            id: "sync",
            label: t("sync.all"),
            run: () => {
              sync();
            },
          },
          { id: "add", label: t("nav.add"), run: add },
          {
            id: "pause",
            label: t(overview.paused ? "monitoring.resume" : "monitoring.pause"),
            run: () => void setMonitoringPaused(!overview.paused).catch(() => undefined),
          },
          ...overview.accounts.map(({ id, provider, alias }) => ({
            id,
            label: `${nameOf(provider)}/${alias}`,
            run: () => {
              open(id);
            },
          })),
        ]),
  ];

  return (
    <div className="flex h-screen flex-col">
      <header
        ref={header}
        className="flex min-h-11 items-center justify-between gap-4 border-b border-line px-5"
      >
        <Prompt page={title} />
        {overview !== undefined && overview.accounts.some(({ manual }) => !manual) && (
          <Button
            primary
            aria-keyshortcuts="Control+R"
            disabled={syncing}
            onClick={() => {
              sync();
            }}
          >
            {t("sync.all")}
          </Button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav
          aria-label={t("nav.label")}
          className="flex shrink-0 flex-col gap-0.5 border-line p-2.5 max-sm:border-b sm:w-44 sm:border-r"
        >
          {TABS.map((name, index) => (
            <NavButton
              key={name}
              text={t(`nav.${name}`)}
              news={name === "overview" ? (overview?.alerts.length ?? 0) : 0}
              digit={index + 1}
              current={
                name === page.name ||
                (name === "accounts" && (page.name === "account" || page.name === "add"))
              }
              onClick={() => {
                go({ name });
              }}
            />
          ))}
        </nav>
        <main className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto p-5 sm:px-6">
          {info !== undefined && info.storage !== "ready" ? (
            <StorageError info={info} now={now} />
          ) : (
            failed && <ErrorState title={t("load.failedTitle")} body={t("load.failedBody")} />
          )}
          {overview?.paused === true && page.name !== "settings" && (
            <div role="status" className="flex flex-wrap items-center gap-2 border border-line p-2">
              <span className="px-1.5">{t("monitoring.paused")}</span>
              <Button onClick={() => void setMonitoringPaused(false).catch(() => undefined)}>
                {t("monitoring.resume")}
              </Button>
            </div>
          )}
          {page.name !== "settings" && (
            <UpdateNotice
              updates={updates}
              ask={page.name === "overview" && (overview?.accounts.length ?? 0) > 0}
            />
          )}
          {page.name === "settings" ? (
            <Settings
              preferences={preferences}
              updates={updates}
              now={now}
              onChange={setPreferences}
            />
          ) : overview === undefined ? (
            !failed && <p role="status">{t("load.loading")}</p>
          ) : page.name === "overview" ? (
            <OverviewPage overview={overview} now={now} onOpen={open} onAdd={add} />
          ) : page.name === "insights" ? (
            <InsightsPage overview={overview} now={now} onAdd={add} />
          ) : page.name === "add" ? (
            <AddAccountPage
              onAdded={open}
              onCancel={() => {
                go({ name: "accounts" });
              }}
            />
          ) : account !== undefined ? (
            <AccountPage
              key={account.id}
              account={account}
              now={now}
              syncing={syncing}
              onSync={sync}
              onBack={() => {
                go({ name: "accounts" });
              }}
            />
          ) : (
            <AccountsPage overview={overview} onOpen={open} onAdd={add} />
          )}
        </main>
      </div>
      <footer className="flex min-h-8 flex-wrap items-center justify-between gap-x-5 bg-raised px-5 text-xs">
        <span className="flex flex-wrap gap-x-3">
          {overview !== undefined && <Counts overview={overview} />}
          <span role="status">{message}</span>
        </span>
        <span className="flex flex-wrap gap-x-4 text-muted">
          {overview !== undefined && (
            <>
              <Hint letter="N" text={t("nav.add")} />
              <Hint letter="K" text={t("palette.title")} />
            </>
          )}
          {info !== undefined && t("app.version", { version: info.version })}
        </span>
      </footer>
      {palette && (
        <Palette
          actions={actions}
          onClose={() => {
            setPalette(false);
          }}
        />
      )}
    </div>
  );
}

function Hint({ letter, text }: { letter: string; text: string }) {
  return (
    <span aria-hidden="true" className="max-sm:hidden">
      <span className="text-accent">{`^${letter}`}</span> {text}
    </span>
  );
}

function Counts({ overview: { accounts } }: { overview: Overview }) {
  const { t } = useTranslation();
  const levels = accounts.map(({ summary }) => levelOf(summary.left));
  const count = (level: string) => levels.filter((l) => l === level).length;
  return (
    <>
      <span>{t("status.accounts", { count: accounts.length })}</span>
      {count("exhausted") > 0 && (
        <span className="text-exhausted">
          {t("status.exhausted", { count: count("exhausted") })}
        </span>
      )}
      {count("critical") > 0 && (
        <span className="text-critical">{t("status.critical", { count: count("critical") })}</span>
      )}
      {count("unknown") > 0 && (
        <span className="text-muted">{t("status.unknown", { count: count("unknown") })}</span>
      )}
    </>
  );
}

function StorageError({ info, now }: { info: AppInfo; now: number }) {
  const { t, i18n } = useTranslation();
  const { busy, error, run } = useCommand();
  if (info.storage === "ready") return null;
  const date = info.backupAt === null ? undefined : formatMoment(info.backupAt, now, i18n.language);
  return (
    <ErrorState
      title={t(`storage.${info.storage}.title`)}
      body={t(`storage.${info.storage}.body`)}
      action={
        info.storage === "damaged" && (
          <>
            <p className="max-w-prose">
              {t(date ? "storage.withBackup" : "storage.withoutBackup")}
            </p>
            <FormError text={error} />
            <Button
              primary
              disabled={busy}
              onClick={() => {
                run(repairStorage);
              }}
            >
              {date ? t("storage.restore", { date }) : t("storage.startOver")}
            </Button>
          </>
        )
      }
    />
  );
}

function NavButton({
  text,
  news,
  digit,
  current,
  onClick,
}: {
  text: string;
  /** Alerts that wait on that page. */
  news: number;
  digit: number;
  current: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-current={current ? "page" : undefined}
      aria-keyshortcuts={`Control+${String(digit)}`}
      className={`flex min-h-8 cursor-pointer items-center justify-between gap-2 px-2.5 text-left lowercase hover:bg-raised ${current ? "bg-raised font-semibold text-accent" : ""}`}
      onClick={onClick}
    >
      <span>
        <span aria-hidden="true" className="inline-block w-4">
          {current ? ">" : ""}
        </span>
        {text}
        {news > 0 && (
          <span className="ml-2 text-warn">
            <span aria-hidden="true">{`!${String(news)}`}</span>
            <span className="sr-only">{t("alerts.count", { count: news })}</span>
          </span>
        )}
      </span>
      <span aria-hidden="true" className="font-normal text-muted">
        ^{digit}
      </span>
    </button>
  );
}

function useAppInfo(): AppInfo | undefined {
  const [info, setInfo] = useState<AppInfo>();
  useEffect(() => {
    let active = true;
    getAppInfo().then(
      (value) => {
        if (active) setInfo(value);
      },
      () => {
        // The page stays usable without the version.
      },
    );
    return () => {
      active = false;
    };
  }, []);
  return info;
}
