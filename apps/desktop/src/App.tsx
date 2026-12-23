import {
  ChartColumn,
  Command,
  CreditCard,
  House,
  type LucideIcon,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { type Action, Palette } from "./components/Palette";
import { useProviderName } from "./components/quota";
import { Button, ErrorState, FormError, NOTICE } from "./components/ui";
import { TitleBar } from "./components/TitleBar";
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
import { OverviewPage } from "./pages/OverviewPage";
import { Settings } from "./Settings";
import { formatMoment, useNow } from "./time";

const TABS = ["overview", "accounts", "insights", "settings"] as const;
const ICONS: Record<(typeof TABS)[number], LucideIcon> = {
  overview: House,
  accounts: CreditCard,
  insights: ChartColumn,
  settings: SlidersHorizontal,
};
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
            label: `${nameOf(provider)} · ${alias}`,
            run: () => {
              open(id);
            },
          })),
        ]),
  ];

  return (
    <div className="flex h-screen flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <aside className="flex shrink-0 flex-col gap-5 border-line bg-side p-3 max-sm:border-b sm:w-50 sm:border-r sm:py-3.5">
          <nav
            aria-label={t("nav.label")}
            className="flex gap-1 max-sm:overflow-x-auto sm:flex-col"
          >
            {TABS.map((name, index) => (
              <NavButton
                key={name}
                Icon={ICONS[name]}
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
          <div className="mt-auto flex flex-col items-stretch gap-2 max-sm:hidden">
            <button
              type="button"
              aria-keyshortcuts="Control+K"
              className="flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left text-muted hover:bg-raised hover:text-text"
              onClick={() => {
                setPalette(true);
              }}
            >
              <Command aria-hidden="true" size={17} />
              {t("palette.title")}
              <Keys digit="K" />
            </button>
            {info !== undefined && (
              <p className="px-2.5 text-xs text-muted">
                {t("app.version", { version: info.version })}
              </p>
            )}
          </div>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header
            ref={header}
            className="flex min-h-17 w-full max-w-300 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 sm:px-6"
          >
            <div className="min-w-0">
              <h1
                className="font-display text-2xl leading-tight font-semibold break-words"
                tabIndex={-1}
              >
                {title}
              </h1>
              {overview !== undefined && page.name === "overview" && <Counts overview={overview} />}
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5">
              <span role="status" className="text-[13px] text-muted">
                {message}
              </span>
              {(page.name === "overview" || page.name === "accounts") &&
                overview?.accounts.some(({ manual }) => !manual) === true && (
                  <Button
                    look={page.name === "overview" ? "primary" : undefined}
                    aria-keyshortcuts="Control+R"
                    disabled={syncing}
                    onClick={() => {
                      sync();
                    }}
                  >
                    <RefreshCw aria-hidden="true" size={15} />
                    {t("sync.all")}
                  </Button>
                )}
            </div>
          </header>
          <main className="relative min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-6 sm:px-6">
            <div className="flex max-w-6xl flex-col gap-6">
              {info !== undefined && info.storage !== "ready" ? (
                <StorageError info={info} now={now} />
              ) : (
                failed && <ErrorState title={t("load.failedTitle")} body={t("load.failedBody")} />
              )}
              {overview?.paused === true && page.name !== "settings" && (
                <div role="status" className={NOTICE}>
                  <span className="mr-auto">{t("monitoring.paused")}</span>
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
            </div>
          </main>
        </div>
      </div>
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

/** A shortcut, shown while its button is pointed at or has the focus. */
function Keys({ digit }: { digit: string }) {
  return (
    <kbd
      aria-hidden="true"
      className="ml-auto font-sans text-xs font-normal text-muted opacity-0 in-[button:focus-visible]:opacity-100 in-[button:hover]:opacity-100 max-sm:hidden"
    >
      {`Ctrl ${digit}`}
    </kbd>
  );
}

function Counts({ overview: { accounts } }: { overview: Overview }) {
  const { t } = useTranslation();
  const levels = accounts.map(({ summary }) => levelOf(summary.left));
  const count = (level: string) => levels.filter((l) => l === level).length;
  return (
    <p className="flex flex-wrap gap-x-3 text-[13px] text-muted">
      <span>{t("status.accounts", { count: accounts.length })}</span>
      {count("exhausted") > 0 && (
        <span className="text-exhausted">
          {t("status.exhausted", { count: count("exhausted") })}
        </span>
      )}
      {count("critical") > 0 && (
        <span className="text-critical">{t("status.critical", { count: count("critical") })}</span>
      )}
      {count("unknown") > 0 && <span>{t("status.unknown", { count: count("unknown") })}</span>}
    </p>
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
              look="primary"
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
  Icon,
  text,
  news,
  digit,
  current,
  onClick,
}: {
  Icon: LucideIcon;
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
      className={`flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left whitespace-nowrap hover:bg-raised max-sm:flex-1 max-sm:justify-center max-sm:gap-2 ${current ? "bg-raised font-semibold" : "text-muted hover:text-text"}`}
      onClick={onClick}
    >
      <Icon
        aria-hidden="true"
        size={17}
        className={`max-[480px]:hidden ${current ? "text-accent" : ""}`}
      />
      {text}
      {news > 0 && (
        <span className="rounded-full bg-accent px-1.5 text-xs leading-4.5 font-semibold text-on-accent">
          <span aria-hidden="true">{news}</span>
          <span className="sr-only">{t("alerts.count", { count: news })}</span>
        </span>
      )}
      {news === 0 && <Keys digit={String(digit)} />}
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
