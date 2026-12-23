import { Copy, type LucideIcon, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import icon from "../../icon.svg";
import { closeWindow, isMaximized, minimizeWindow, onWindowResized, toggleMaximized } from "../ipc";

/** The title bar of the main window. Tauri moves the window from it and maximizes it on a double click. */
export function TitleBar() {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const read = () => {
      isMaximized().then(setMaximized, () => undefined);
    };
    read();
    const stop = onWindowResized(read);
    return () => {
      void stop.then((unlisten) => {
        unlisten();
      });
    };
  }, []);
  return (
    <div
      data-tauri-drag-region="deep"
      className="flex h-10 shrink-0 items-stretch justify-between border-b border-line bg-side select-none"
    >
      <div className="flex items-center gap-2 pl-3.5">
        <img src={icon} alt="" draggable={false} className="size-5.5 rounded-md" />
        <span className="font-display text-[15px] font-semibold">{t("app.name")}</span>
      </div>
      <div className="flex">
        <WindowButton Icon={Minus} label={t("titleBar.minimize")} run={minimizeWindow} />
        <WindowButton
          Icon={maximized ? Copy : Square}
          label={t(maximized ? "titleBar.restore" : "titleBar.maximize")}
          run={toggleMaximized}
        />
        <WindowButton Icon={X} label={t("titleBar.close")} run={closeWindow} close />
      </div>
    </div>
  );
}

function WindowButton({
  Icon,
  label,
  run,
  close = false,
}: {
  Icon: LucideIcon;
  label: string;
  run: () => Promise<void>;
  close?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid w-12 cursor-pointer place-items-center text-muted focus-visible:-outline-offset-2 ${close ? "hover:bg-exhausted hover:text-bg" : "hover:bg-raised hover:text-accent"}`}
      onClick={() => void run().catch(() => undefined)}
    >
      <Icon
        aria-hidden="true"
        size={close ? 17 : 15}
        className={Icon === Copy ? "-scale-x-100" : ""}
      />
    </button>
  );
}
