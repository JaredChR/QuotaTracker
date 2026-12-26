import { Plus, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AccountPanel } from "./components/AccountPanel";
import { type Action, Palette } from "./components/Palette";
import { Mark } from "./components/Mark";
import { useProviderName } from "./components/quota";
import { Button, ErrorState, FormError, NOTICE, PageTitle, Status } from "./components/ui";
import { UpdateNotice, useUpdates } from "./components/Updates";
import { WindowButtons } from "./components/WindowButtons";
import type { AppInfo } from "./generated/AppInfo";
import type { Preferences } from "./generated/Preferences";
import { getAppInfo, onAccountAsked, repairStorage, setMonitoringPaused, takeAccount } from "./ipc";
import { useCommand, useOverview, useSync } from "./overview";
import { AddAccountPage } from "./pages/AddAccountPage";
import { QuotasPage } from "./pages/QuotasPage";
import { Settings } from "./Settings";
import { formatMoment, useNow } from "./time";

const TABS = ["quotas", "settings"] as const;
type Page =
  | { name: "settings" | "add" }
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
  const info = useAppInfo();
  const updates = useUpdates();
  const { overview, failed } = useOverview(now);
  const { syncing, target, message, good, stays, sync } = useSync();
  const accounts = overview?.accounts ?? [];
  const main = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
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
      const title = frame.current?.querySelector<HTMLElement>("aside h1");
      // The tray can ask for an account before the accounts are here.
      if (title != null) loaded.current = page;
      title?.focus();
      return;
    }
    loaded.current = page;
    if (main.current === null) return;
    if (page.name === "quotas" && page.closed !== undefined) {
      const row = [...main.current.querySelectorAll<HTMLElement>("[data-account]")].find(
        ({ dataset }) => dataset.account === page.closed,
      );
      if (row !== undefined) {
        row.focus();
        return;
      }
    }
    main.current.scrollTop = 0;
    main.current.querySelector("h1")?.focus();
  }, [page, ready]);
  const open = (id: string) => {
    go({ name: "quotas", open: id });
  };
  const add = () => {
    go({ name: "add" });
  };

  // Before the page is painted, so that a key never meets the shortcuts of the page before.
  useLayoutEffect(() => {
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
    page.name === "quotas" ? overview?.accounts.find(({ id }) => id === page.open) : undefined;
  const opened = account?.id;
  const close = useCallback(() => {
    go(opened === undefined ? { name: "quotas" } : { name: "quotas", closed: opened });
  }, [go, opened]);
  useEffect(() => {
    if (opened === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A dialog and an open list close first, and Esc never loses what the user types.
      if (document.querySelector("dialog[open]") !== null) return;
      if (event.target instanceof Element && event.target.matches(TYPING)) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [opened, close]);
  // This one knows more about itself, so it writes its own title.
  const ownTitle = page.name === "add" && ready;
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
            label: `${nameOf(provider)} ${alias}`,
            run: () => {
              open(id);
            },
          })),
        ]),
  ];

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-bg">
      <header className="flex shrink-0 flex-wrap items-stretch border-b border-line bg-side px-3 sm:h-11 sm:pr-34.5 sm:pl-6">
        <div
          data-tauri-drag-region="deep"
          className="flex h-11 items-center gap-2.5 px-2 text-sm font-semibold select-none max-sm:basis-full"
        >
          <Mark />
          {t("app.name")}
        </div>
        <nav aria-label={t("nav.label")} className="flex max-sm:h-9 max-sm:basis-full sm:ml-3">
          {TABS.map((name, index) => (
            <NavButton
              key={name}
              text={t(`nav.${name}`)}
              news={name === "quotas" ? (overview?.alerts.length ?? 0) : 0}
              digit={index + 1}
              current={name === page.name || (name === "quotas" && page.name === "add")}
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
          className="grid w-11 cursor-pointer place-items-center text-muted -outline-offset-2! hover:bg-raised hover:text-text max-sm:hidden"
          onClick={() => {
            setPalette(true);
          }}
        >
          <Search aria-hidden="true" size={15} />
        </button>
      </header>
      <WindowButtons />
      <div ref={frame} className="flex min-h-0 flex-1">
        <main
          ref={main}
          className={`relative min-w-0 flex-1 overflow-y-auto px-5 [scrollbar-gutter:stable_both-edges] ${account === undefined ? "" : "max-[859px]:hidden"}`}
        >
          <div className="mx-auto flex max-w-240 flex-col gap-6 pt-8 pb-10 max-sm:pt-4">
            {!ownTitle && (
              <PageTitle title={t(`nav.${page.name}`)}>
                {target === undefined && <Status text={message} good={good} stays={stays} />}
                {page.name === "quotas" &&
                  overview?.accounts.some(({ manual }) => !manual) === true && (
                    <Button
                      aria-keyshortcuts="Control+R"
                      disabled={syncing}
                      onClick={() => {
                        sync();
                      }}
                    >
                      <RefreshCw aria-hidden="true" size={13} />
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
            )}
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
              <UpdateNotice updates={updates} ask={page.name === "quotas" && accounts.length > 0} />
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
            ) : page.name === "add" ? (
              <AddAccountPage
                onAdded={open}
                onCancel={() => {
                  go({ name: "quotas" });
                }}
              />
            ) : (
              <QuotasPage
                overview={overview}
                now={now}
                selected={opened}
                onOpen={open}
                onAdd={add}
              />
            )}
          </div>
        </main>
        {account !== undefined && (
          <AccountPanel
            key={account.id}
            account={account}
            now={now}
            syncing={syncing}
            status={target === account.id && <Status text={message} good={good} stays={stays} />}
            onSync={sync}
            onClose={close}
            onDeleted={() => {
              go({ name: "quotas" });
            }}
          />
        )}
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
      title={`Ctrl+${String(digit)}`}
      className={`relative flex cursor-pointer items-center gap-2 px-3 whitespace-nowrap -outline-offset-2! ${current ? "font-semibold after:absolute after:inset-x-3 after:-bottom-px after:border-b-2 after:border-text" : "text-muted hover:text-text"}`}
      onClick={onClick}
    >
      {text}
      {news > 0 && (
        <span className="rounded-full bg-accent px-1.5 text-xs leading-4.5 font-semibold text-on-accent">
          <span aria-hidden="true">{news}</span>
          <span className="sr-only">{t("alerts.count", { count: news })}</span>
        </span>
      )}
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
