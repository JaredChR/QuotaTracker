import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { EmptyState, ErrorState, Prompt } from "./components/console";
import type { AppInfo } from "./generated/AppInfo";
import type { Preferences } from "./generated/Preferences";
import { getAppInfo } from "./ipc";
import { Settings } from "./Settings";

const PAGES = ["overview", "accounts", "settings"] as const;
type Page = (typeof PAGES)[number];

/** The main window. */
export function App({ initial }: { initial: Preferences }) {
  const { t } = useTranslation();
  const [page, setPage] = useState<Page>("overview");
  const [preferences, setPreferences] = useState(initial);
  const info = useAppInfo();
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = PAGES[Number(event.key) - 1];
      if (!event.ctrlKey || event.altKey || event.shiftKey || target === undefined) return;
      event.preventDefault();
      setPage(target);
      // Tells screen readers where they are, as a page load would.
      header.current?.querySelector("h1")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="flex h-screen flex-col">
      <header ref={header} className="flex min-h-11 items-center border-b border-line px-5">
        <Prompt page={t(`nav.${page}`)} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav
          aria-label={t("nav.label")}
          className="flex shrink-0 flex-col gap-0.5 border-line p-2.5 max-sm:border-b sm:w-44 sm:border-r"
        >
          {PAGES.map((name, index) => (
            <NavButton
              key={name}
              text={t(`nav.${name}`)}
              digit={index + 1}
              current={name === page}
              onClick={() => {
                setPage(name);
              }}
            />
          ))}
        </nav>
        <main className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto p-5 sm:px-6">
          {info !== undefined && info.storage !== "ready" && (
            <ErrorState
              title={t(`storage.${info.storage}.title`)}
              body={t(`storage.${info.storage}.body`)}
            />
          )}
          {page === "settings" ? (
            <Settings preferences={preferences} onChange={setPreferences} />
          ) : (
            <EmptyState title={t("empty.title")} body={t("empty.body")} />
          )}
        </main>
      </div>
      <footer className="flex min-h-8 flex-wrap items-center justify-between gap-x-5 bg-raised px-5 text-xs">
        <span>{t("status.accounts", { count: 0 })}</span>
        {info !== undefined && (
          <span className="text-muted">{t("app.version", { version: info.version })}</span>
        )}
      </footer>
    </div>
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
      className={`flex min-h-8 cursor-pointer items-center justify-between gap-2 px-2.5 text-left lowercase hover:bg-raised ${current ? "bg-raised font-semibold text-accent" : ""}`}
      onClick={onClick}
    >
      <span>
        <span aria-hidden="true" className="inline-block w-4">
          {current ? ">" : ""}
        </span>
        {text}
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
