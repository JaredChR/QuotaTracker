import { Bell, CircleSlash, Gauge, LogOut, RotateCcw, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AlertView } from "../generated/AlertView";
import type { Overview } from "../generated/Overview";
import type { WindowName } from "../generated/WindowName";
import { dismissAlerts } from "../ipc";
import { formatDuration } from "../time";
import { AccountName } from "./quota";
import { Button, WHOLE_ROW } from "./ui";

const LOOKS = {
  used: [Gauge, "text-warn"],
  exhausted: [CircleSlash, "text-exhausted"],
  reset: [RotateCcw, "text-ok"],
  signedOut: [LogOut, "text-critical"],
  failing: [TriangleAlert, "text-critical"],
} as const;

interface Props {
  overview: Overview | undefined;
  now: number;
  onOpen: (id: string) => void;
}

/** The bell of the top bar, and what happened since the user last cleared it. */
export function Notifications({ overview, now, onOpen }: Props) {
  const { t, i18n } = useTranslation();
  const sentence = useSentence();
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = () => document.getElementById(`${id}-box`);
  const news = (overview?.alerts ?? []).flatMap((alert) => {
    const account = overview?.accounts.find((a) => a.id === alert.account);
    return account === undefined ? [] : [{ alert, account }];
  });
  const count = news.length;
  const label = t("alerts.title");
  return (
    <>
      <button
        type="button"
        popoverTarget={`${id}-box`}
        aria-haspopup="dialog"
        aria-label={count === 0 ? label : `${label}, ${String(count)}`}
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
        id={`${id}-box`}
        popover="auto"
        role={open ? "dialog" : undefined}
        aria-label={open ? label : undefined}
        // Esc closes this before the open account.
        data-picker-open={open ? "" : undefined}
        tabIndex={-1}
        className="picker w-95 p-0! outline-none"
        onToggle={(event) => {
          setOpen(event.newState === "open");
        }}
      >
        {open && (
          <>
            <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1.5 pr-1.5 pl-4">
              <h2 className="font-semibold">{label}</h2>
              {count > 0 && (
                <Button
                  look="plain"
                  onClick={() => {
                    // The button goes away with the news.
                    box()?.focus();
                    void dismissAlerts().catch(() => undefined);
                  }}
                >
                  {t("alerts.clear")}
                </Button>
              )}
            </div>
            {count === 0 ? (
              <div className="flex flex-col items-center gap-1 px-6 py-9 text-center">
                <Bell aria-hidden="true" size={22} className="mb-2 text-muted" />
                <p className="font-medium">{t("alerts.empty")}</p>
                <p className="text-xs text-muted">{t("alerts.emptyHelp")}</p>
              </div>
            ) : (
              <ul className="max-h-[min(26rem,70vh)] divide-y divide-line overflow-y-auto">
                {news.map(({ alert, account }) => {
                  const [Icon, color] = LOOKS[alert.kind];
                  return (
                    <li
                      key={`${alert.account} ${alert.kind} ${String(alert.at)} ${JSON.stringify(alert.limit)} ${String(alert.group)}`}
                      className="relative flex items-start gap-3 px-4 py-3 focus-within:bg-raised hover:bg-raised"
                    >
                      <Icon aria-hidden="true" size={16} className={`mt-0.75 shrink-0 ${color}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <button
                            type="button"
                            className={`min-w-0 text-left font-semibold ${WHOLE_ROW}`}
                            onClick={() => {
                              box()?.hidePopover();
                              onOpen(alert.account);
                            }}
                          >
                            <AccountName account={account} />
                          </button>
                          <span className="shrink-0 text-xs text-muted">
                            {t("fresh.ago", { age: formatDuration(now - alert.at, i18n.language) })}
                          </span>
                        </div>
                        <p className="mt-0.5 leading-snug">{sentence(alert)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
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
