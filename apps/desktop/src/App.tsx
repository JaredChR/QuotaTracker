import {
  Gauge,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AccountPanel } from "./components/AccountPanel";
import { AddAccount } from "./components/AddAccount";
import { type NotificationError, Notifications } from "./components/Alerts";
import { type Action, Palette } from "./components/Palette";
import { Mark } from "./components/Mark";
import { ProviderLogo } from "./components/ProviderLogo";
import { QuotaText, useProviderName } from "./components/quota";
import { Button, ErrorState, FormError, NOTICE, PageTitle, Toast } from "./components/ui";
import { UpdateNotice, useUpdates } from "./components/Updates";
import { WindowButtons } from "./components/WindowButtons";
import type { AppInfo } from "./generated/AppInfo";
import type { Preferences } from "./generated/Preferences";
import { getAppInfo, onAccountAsked, repairStorage, takeAccount } from "./ipc";
import { NO_FILTERS, availableFilters, byProvider } from "./model";
import { useCommand, useMonitoring, useOverview, useSync } from "./overview";
import { QuotasPage } from "./pages/QuotasPage";
import { Settings } from "./Settings";
import { formatMoment, useNow } from "./time";

const TABS = ["quotas", "settings"] as const;
type Page =
  | { name: "settings" }
  | {
      name: "quotas";
      /** The account that is open next to the list. */
      open?: string;
      /** The account that was just closed, whose row gets the focus. */
      closed?: string;
    };

/** Controls with their own use for Esc. */
const TYPING = "select, option, textarea, input:not([type=checkbox], [type=radio])";

/** The main window. */
export function App({ initial }: { initial: Preferences }) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  const now = useNow();
  const [page, setPage] = useState<Page>({ name: "quotas" });
  const [preferences, setPreferences] = useState(initial);
  const [palette, setPalette] = useState(false);
  const [adding, setAdding] = useState(false);
  const info = useAppInfo();
  const updates = useUpdates();
  const { overview, failed } = useOverview(now);
  const accounts = overview?.accounts ?? [];
  const { syncing, status, sync } = useSync(accounts);
  const monitoring = useMonitoring(overview?.paused);
  const [notificationError, setNotificationError] = useState<NotificationError>();
  useEffect(() => {
    if (!notificationError) return;
    const timer = setTimeout(() => {
      setNotificationError(undefined);
    }, 6000);
    return () => {
      clearTimeout(timer);
    };
  }, [notificationError]);
  const [filters, setFilters] = useState(NO_FILTERS);
  const available = availableFilters(accounts, filters);
  if (available !== filters) setFilters(available);
  const main = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const ready = overview !== undefined;

  const go = useCallback((next: Page) => {
    setPage(next);
  }, []);
  // The popover opens this window on one account.
  useEffect(() => {
    const show = () => {
      takeAccount().then(
        (id) => {
          if (id !== null) go({ name: "quotas", open: id });
        },
        () => undefined,
      );
    };
    show();
    const stop = onAccountAsked(show);
    return () => {
      void stop.then((unlisten) => {
        unlisten();
      });
    };
  }, [go]);
  // Tells screen readers where they are, as a page load would. A form can take the focus after this.
  const loaded = useRef(page);
  useEffect(() => {
    if (loaded.current === page) return;
    if (page.name === "quotas" && page.open !== undefined) {
      const title = main.current?.querySelector<HTMLElement>("#account-title");
      // The tray can ask for an account before the accounts are here.
      if (title != null) loaded.current = page;
      title?.focus();
      return;
    }
    loaded.current = page;
    if (list.current === null) return;
    if (page.name === "quotas" && page.closed !== undefined) {
      const row = [...list.current.querySelectorAll<HTMLElement>("[data-account]")].find(
        ({ dataset }) => dataset.account === page.closed,
      );
      if (row !== undefined) {
        row.focus();
        return;
      }
    }
    list.current.scrollTop = 0;
    list.current.querySelector("h1")?.focus();
  }, [page, ready]);
  const open = (id: string) => {
    go({ name: "quotas", open: id });
  };
  const add = () => {
    setAdding(true);
  };

  // Before the page is painted, so that a key never meets the shortcuts of the page before.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const tab = TABS[Number(key) - 1];
      if (tab === undefined && !["r", "n", "k"].includes(key)) return;
      event.preventDefault();
      // What is open over the page comes first. The search only lists what these keys do, so it gives way.
      const over = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (over !== null) {
        if (over.dataset.palette === undefined) return;
        over.close();
        if (key === "k") return;
      }
      document.querySelector<HTMLElement>("[data-picker-open]")?.hidePopover();
      if (tab !== undefined) go({ name: tab });
      // Without data these do nothing, but the browser must not reload the page or open a window.
      else if (key === "r") {
        if (ready) sync();
      } else if (key === "n") {
        if (ready) setAdding(true);
      } else setPalette(true);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [go, ready, sync]);

  const account =
    page.name === "quotas" ? overview?.accounts.find(({ id }) => id === page.open) : undefined;
  const opened = account?.id;
  const close = () => {
    go(opened === undefined ? { name: "quotas" } : { name: "quotas", closed: opened });
  };
  useEffect(() => {
    if (opened === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A dialog and an open list close first, and Esc never loses what the user types.
      if (document.querySelector("dialog[open], [data-picker-open]") !== null) return;
      if (event.target instanceof Element && event.target.matches(TYPING)) return;
      go({ name: "quotas", closed: opened });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [opened, go]);
  const keys = (text: string) => (
    <kbd aria-hidden="true" className="font-sans text-xs text-muted">
      {text}
    </kbd>
  );
  const actions: Action[] = palette
    ? [
        ...byProvider(accounts).map(({ id, provider, alias, summary }): Action => ({
          id,
          group: "accounts",
          label: alias,
          note: nameOf(provider),
          icon: <ProviderLogo provider={provider} />,
          end: <QuotaText left={summary.left} />,
          run: () => {
            open(id);
          },
        })),
        ...TABS.map((name, index): Action => ({
          id: name,
          group: "actions",
          label: t("palette.go", { page: t(`nav.${name}`) }),
          icon: name === "quotas" ? <Gauge size={16} /> : <SettingsIcon size={16} />,
          end: keys(`Ctrl+${String(index + 1)}`),
          run: () => {
            go({ name });
          },
        })),
        ...(overview === undefined
          ? []
          : ([
              {
                id: "sync",
                group: "actions",
                label: t("sync.all"),
                icon: <RefreshCw size={16} />,
                end: keys("Ctrl+R"),
                run: () => {
                  sync();
                },
              },
              {
                id: "add",
                group: "actions",
                label: t("nav.add"),
                icon: <Plus size={16} />,
                end: keys("Ctrl+N"),
                run: add,
              },
              {
                id: "pause",
                group: "actions",
                label: t(overview.paused ? "monitoring.resume" : "monitoring.pause"),
                icon: overview.paused ? <Play size={16} /> : <Pause size={16} />,
                run: monitoring.toggle,
              },
            ] satisfies Action[])),
      ]
    : [];

  return (
    <div className="relative flex h-screen flex-col overflow-clip bg-bg">
      <header className="flex shrink-0 flex-wrap items-stretch border-b border-line bg-side px-3 sm:h-11 sm:pr-34.5 sm:pl-6">
        <div
          data-tauri-drag-region="deep"
          className="flex h-11 items-center gap-2.5 px-2 text-sm font-semibold select-none max-sm:basis-full"
        >
          <Mark />
          {t("app.name")}
        </div>
        <nav aria-label={t("nav.label")} className="flex max-sm:h-9 max-sm:flex-1 sm:ml-3">
          {TABS.map((name, index) => (
            <NavButton
              key={name}
              text={t(`nav.${name}`)}
              digit={index + 1}
              current={name === page.name}
              onClick={() => {
                go({ name });
              }}
            />
          ))}
        </nav>
        {/* The window also moves from the empty part. */}
        <div data-tauri-drag-region="deep" className="flex-1 max-sm:hidden" />
        <button
          type="button"
          aria-label={t("palette.title")}
          aria-keyshortcuts="Control+K"
          title={`${t("palette.title")} (Ctrl+K)`}
          className="grid w-11 cursor-pointer place-items-center text-muted -outline-offset-2! hover:bg-raised hover:text-text"
          onClick={() => {
            setPalette(true);
          }}
        >
          <Search aria-hidden="true" size={15} />
        </button>
        <Notifications
          overview={overview}
          now={now}
          onOpen={open}
          onClosedError={setNotificationError}
        />
      </header>
      <WindowButtons />
      {/* The open account is a part of the page, also when it takes the place of the list. */}
      <main ref={main} className="flex min-h-0 flex-1">
        <div
          ref={list}
          className={`relative min-w-0 flex-1 overflow-y-auto px-5 [scrollbar-gutter:stable_both-edges] ${account === undefined ? "" : "max-[859px]:hidden"}`}
        >
          <div
            className={`mx-auto flex flex-col gap-6 pt-8 pb-10 max-sm:pt-4 ${page.name === "settings" ? "max-w-190" : "max-w-240"}`}
          >
            <PageTitle title={t(`nav.${page.name}`)}>
              {page.name === "quotas" &&
                overview?.accounts.some(({ manual }) => !manual) === true && (
                  <Button
                    aria-keyshortcuts="Control+R"
                    disabled={syncing.size > 0}
                    onClick={() => {
                      sync();
                    }}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      size={13}
                      className={syncing.size > 0 ? "motion-safe:animate-spin" : ""}
                    />
                    {t("sync.all")}
                  </Button>
                )}
              {page.name === "quotas" && accounts.length > 0 && (
                <Button look="primary" aria-keyshortcuts="Control+N" onClick={add}>
                  <Plus aria-hidden="true" size={14} />
                  {t("nav.add")}
                </Button>
              )}
            </PageTitle>
            {info !== undefined && info.storage !== "ready" ? (
              <StorageError info={info} now={now} />
            ) : (
              failed &&
              !ready && <ErrorState title={t("load.failedTitle")} body={t("load.failedBody")} />
            )}
            {overview?.paused === true && page.name !== "settings" && (
              <div role="status" className={NOTICE}>
                <span className="mr-auto">{t("monitoring.paused")}</span>
                <Button disabled={monitoring.busy} onClick={monitoring.toggle}>
                  {t("monitoring.resume")}
                </Button>
              </div>
            )}
            {page.name !== "settings" && (
              <UpdateNotice updates={updates} ask={accounts.length > 0} />
            )}
            {page.name === "settings" ? (
              <Settings
                preferences={preferences}
                updates={updates}
                version={info?.version}
                now={now}
                onChange={setPreferences}
              />
            ) : overview === undefined ? (
              !failed && <p role="status">{t("load.loading")}</p>
            ) : (
              <QuotasPage
                overview={overview}
                now={now}
                selected={opened}
                filters={filters}
                syncing={syncing}
                onFilter={setFilters}
                onOpen={open}
                onAdd={add}
              />
            )}
          </div>
        </div>
        {account !== undefined && (
          <AccountPanel
            key={account.id}
            account={account}
            now={now}
            syncing={syncing.has(account.id)}
            onSync={sync}
            onClose={close}
            onDeleted={() => {
              go({ name: "quotas" });
            }}
          />
        )}
      </main>
      {monitoring.error || (failed && ready) ? (
        <Toast text={monitoring.error ?? t("load.cached")} look="bad" stays />
      ) : notificationError ? (
        <Toast text={t(`alerts.${notificationError}`)} look="bad" stays />
      ) : (
        <Toast {...status} />
      )}
      {adding && (
        <AddAccount
          onAdded={open}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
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
  text,
  digit,
  current,
  onClick,
}: {
  text: string;
  digit: number;
  current: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={current ? "page" : undefined}
      aria-keyshortcuts={`Control+${String(digit)}`}
      title={`Ctrl+${String(digit)}`}
      className={`relative flex cursor-pointer items-center gap-2 px-3 whitespace-nowrap -outline-offset-2! ${current ? "font-semibold after:absolute after:inset-x-3 after:-bottom-px after:border-b-2 after:border-text" : "text-muted hover:text-text"}`}
      onClick={onClick}
    >
      {text}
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
