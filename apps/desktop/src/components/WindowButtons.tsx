import { Copy, type LucideIcon, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { closeWindow, isMaximized, minimizeWindow, onWindowResized, toggleMaximized } from "../ipc";

/** The buttons of the main window, which has no Windows frame. The headers of the page move it. */
export function WindowButtons() {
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
    <div data-window-buttons className="absolute top-1 right-1 z-30 flex sm:top-3.5 sm:right-3.5">
      <WindowButton Icon={Minus} label={t("titleBar.minimize")} run={minimizeWindow} />
      <WindowButton
        Icon={maximized ? Copy : Square}
        label={t(maximized ? "titleBar.restore" : "titleBar.maximize")}
        run={toggleMaximized}
      />
      <WindowButton Icon={X} label={t("titleBar.close")} run={closeWindow} close />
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
  // The close button also takes the corner of the screen, where the pointer stops when it is thrown there.
  const look = close
    ? "after:absolute after:-top-1 after:-right-1 after:bottom-0 after:left-0 sm:after:-top-3.5 sm:after:-right-3.5 hover:bg-exhausted hover:text-bg"
    : "hover:bg-raised hover:text-text";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`relative grid h-9 w-11 cursor-pointer place-items-center rounded-md text-muted ${look}`}
      onClick={() => void run().catch(() => undefined)}
    >
      <Icon
        aria-hidden="true"
        size={close ? 17 : 14}
        className={Icon === Copy ? "-scale-x-100" : ""}
      />
    </button>
  );
}
