import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button, EmptyState, Prompt } from "./components/console";
import { hidePopover, openDashboard } from "./ipc";

/** The small window next to the tray icon. */
export function Popover() {
  const { t } = useTranslation();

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
      <header className="flex min-h-11 items-center border-b border-line px-3.5">
        <Prompt />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto p-3.5">
        <EmptyState title={t("empty.title")} body={t("empty.body")} />
      </main>
      <footer className="flex min-h-10 items-center bg-raised px-2">
        <Button primary onClick={() => void openDashboard()}>
          {t("tray.open")}
        </Button>
      </footer>
    </div>
  );
}
