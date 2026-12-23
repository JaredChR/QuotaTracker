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
    <div data-window-buttons className="absolute top-0 right-0 z-30 flex">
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
  // They touch the edge of the window, so a pointer thrown at the corner closes a maximized one.
  const look = close ? "hover:bg-exhausted hover:text-bg" : "hover:bg-raised hover:text-text";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid h-11 w-11.5 cursor-pointer place-items-center text-muted -outline-offset-2! ${look}`}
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
