import { Bell, Check, CircleSlash, Gauge, LogOut, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AlertView } from "../generated/AlertView";
import type { Overview } from "../generated/Overview";
import type { WindowName } from "../generated/WindowName";
import { dismissAlerts, readAlerts } from "../ipc";
import { formatDuration } from "../time";
import { AccountName } from "./quota";
import { Button, WHOLE_ROW, revealRow } from "./ui";

const LOOKS = {
  used: [Gauge, "text-warn"],
  exhausted: [CircleSlash, "text-exhausted"],
  reset: [RotateCcw, "text-ok"],
  signedOut: [LogOut, "text-critical"],
  failing: [TriangleAlert, "text-critical"],
} as const;

export type NotificationError = "readFailed" | "clearFailed";

interface Props {
  overview: Overview | undefined;
  now: number;
  onOpen: (id: string) => void;
  onClosedError: (error: NotificationError | undefined) => void;
}

/** The bell of the top bar, and what happened since the user last cleared it. */
export function Notifications({ overview, now, onOpen, onClosedError }: Props) {
  const { t, i18n } = useTranslation();
  const sentence = useSentence();
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<NotificationError>();
  // A write can fail after the list has closed, including during navigation.
  const visible = useRef(false);
  const latest = useRef(0);
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  const accounts = new Map(overview?.accounts.map((a) => [a.id, a]));
  const news = (overview?.alerts ?? []).flatMap((alert) => {
    const account = accounts.get(alert.account);
    return account === undefined ? [] : [{ alert, account }];
  });
  const count = news.filter(({ alert }) => !alert.read).length;
  const change = (action: Promise<void>, failure: NotificationError) => {
    // The button goes away with what is new.
    box.current?.focus();
    const turn = ++latest.current;
    setError(undefined);
    void action.catch(() => {
      if (turn !== latest.current) return;
      setError(failure);
      if (!visible.current) onClosedError(failure);
    });
  };
  const read = (which: string | null) => {
    change(readAlerts(which), "readFailed");
  };
  const label = t("alerts.title");
  return (
    <>
      <button
        type="button"
        popoverTarget={`${id}-box`}
        aria-haspopup="dialog"
        aria-label={count === 0 ? label : `${label}, ${t("alerts.unseen", { count })}`}
        title={label}
        className={`relative grid w-11 cursor-pointer place-items-center -outline-offset-2! hover:bg-raised hover:text-text ${open ? "bg-raised text-text" : "text-muted"}`}
      >
        <Bell aria-hidden="true" size={16} />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 left-1/2 ml-0.5 min-w-4 max-sm:top-0.5 rounded-full bg-accent px-1 text-center text-[11px] leading-4 font-semibold text-on-accent"
          >
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      <div
        ref={box}
        id={`${id}-box`}
        popover="auto"
        role={open ? "dialog" : undefined}
        aria-label={open ? label : undefined}
        // Esc closes this before the open account.
        data-picker-open={open ? "" : undefined}
        tabIndex={-1}
        className="picker w-95 p-0! outline-none open:flex open:flex-col"
        onToggle={(event) => {
          visible.current = event.newState === "open";
          setOpen(visible.current);
          if (visible.current) onClosedError(undefined);
        }}
      >
        {open && (
          <>
            <h2 className="border-b border-line px-4 py-3 font-semibold">{label}</h2>
            {error && (
              <p role="alert" className="px-4 py-2 text-critical">
                {t(`alerts.${error}`)}
              </p>
            )}
            {news.length === 0 ? (
              <div className="flex flex-col items-center gap-1 px-6 py-9 text-center">
                <Bell aria-hidden="true" size={22} className="mb-2 text-muted" />
                <p className="font-medium">{t("alerts.empty")}</p>
                <p className="text-xs text-muted">{t("alerts.emptyHelp")}</p>
              </div>
            ) : (
              <ul className="min-h-0 max-h-[min(26rem,70vh)] divide-y divide-line overflow-y-auto">
                {news.map(({ alert, account }, index) => {
                  const [Icon, color] = LOOKS[alert.kind];
                  const description = `${id}-alert-${String(index)}`;
                  return (
                    <li
                      key={alert.id}
                      className="relative flex items-start gap-3 px-4 py-3 focus-within:bg-raised hover:bg-raised"
                    >
                      <Icon
                        aria-hidden="true"
                        size={16}
                        className={`mt-0.75 shrink-0 ${alert.read ? "text-muted" : color}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <button
                            type="button"
                            aria-describedby={description}
                            onFocus={revealRow}
                            className={`min-w-0 text-left ${alert.read ? "text-muted" : "font-semibold"} ${WHOLE_ROW}`}
                            onClick={() => {
                              if (!alert.read) read(alert.id);
                              visible.current = false;
                              box.current?.hidePopover();
                              onOpen(alert.account);
                            }}
                          >
                            <AccountName account={account} />
                            {!alert.read && <span className="sr-only">, {t("alerts.new")}</span>}
                          </button>
                          <span className="shrink-0 text-xs text-muted">
                            {now - alert.at < 60_000
                              ? t("fresh.now")
                              : t("fresh.ago", {
                                  age: formatDuration(now - alert.at, i18n.language),
                                })}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-3">
                          <p
                            id={description}
                            className={`leading-snug wrap-anywhere ${alert.read ? "text-muted" : ""}`}
                          >
                            {sentence(alert)}
                          </p>
                          {!alert.read && (
                            <Button
                              look="plain"
                              className="relative z-10 -my-2 -mr-2.5 w-8 shrink-0 px-0! text-muted"
                              aria-label={`${t("alerts.see")}: ${account.alias}`}
                              title={t("alerts.see")}
                              onClick={() => {
                                read(alert.id);
                              }}
                            >
                              <Check aria-hidden="true" size={15} />
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {news.length > 0 && (
              <div className="flex justify-between gap-2 border-t border-line p-1.5">
                {count > 0 && (
                  <Button
                    look="plain"
                    onClick={() => {
                      read(null);
                    }}
                  >
                    {t("alerts.seeAll")}
                  </Button>
                )}
                <Button
                  look="plain"
                  className="ml-auto"
                  onClick={() => {
                    change(dismissAlerts(), "clearFailed");
                  }}
                >
                  {t("alerts.clear")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** The same sentences as in the Windows notifications. */
function useSentence(): (alert: AlertView) => string {
  const { t } = useTranslation();
  const limitOf = (name: WindowName) => {
    switch (name.kind) {
      case "rolling":
        return name.minutes % 60 === 0
          ? t("notice.limit.hours", { hours: name.minutes / 60 })
          : t("notice.limit.minutes", { minutes: name.minutes });
      case "other":
        return t("notice.limit.other", { label: name.label });
      default:
        return t(`notice.limit.${name.kind}`);
    }
  };
  return ({ kind, percent, limit, group }) => {
    const name = limit === null ? "" : limitOf(limit);
    return t(`notice.${kind}`, {
      percent: percent === null ? null : 100 - percent,
      limit: group === null ? name : `${name} (${group})`,
    });
  };
}
