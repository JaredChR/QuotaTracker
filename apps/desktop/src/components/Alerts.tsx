import { ChevronDown, CircleSlash, Gauge, LogOut, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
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
  overview: Overview;
  now: number;
  onOpen: (id: string) => void;
}

const CARD = "relative rounded-lg border border-line bg-card";
const dismiss = () => void dismissAlerts().catch(() => undefined);

/** What happened since the user last dismissed it: the last one as a card, and all of them when it is opened. */
export function Alerts({ overview: { alerts, accounts }, now, onOpen }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const known = alerts.flatMap((alert) => {
    const account = accounts.find(({ id }) => id === alert.account);
    return account === undefined ? [] : [{ alert, account }];
  });
  const [last] = known;
  if (last === undefined) return null;
  const several = known.length > 1;
  const toggle = () => {
    setOpen(!open);
  };
  if (several && open)
    return (
      <section aria-label={t("alerts.title")} className={CARD}>
        <header className="flex items-center gap-1 border-b border-line py-1.5 pr-1.5 pl-4">
          <h2 className="mr-auto font-semibold">{t("alerts.count", { count: known.length })}</h2>
          <Button look="plain" onClick={dismiss}>
            {t("alerts.dismissAll")}
          </Button>
          <Button
            look="plain"
            className="w-9 px-0!"
            aria-expanded
            aria-label={t("alerts.less")}
            title={t("alerts.less")}
            // The card that was pressed is gone, so the focus goes to what closes it.
            ref={(button) => button?.focus()}
            onClick={toggle}
          >
            <ChevronDown aria-hidden="true" size={16} className="rotate-180" />
          </Button>
        </header>
        <ul className="max-h-80 divide-y divide-line overflow-y-auto">
          {known.map(({ alert, account }) => (
            <li
              key={`${alert.account} ${alert.kind} ${String(alert.at)} ${JSON.stringify(alert.limit)} ${String(alert.group)}`}
              className="relative flex items-center gap-3.5 px-4 py-3 hover:bg-raised"
            >
              <News alert={alert} account={account} now={now}>
                <button
                  type="button"
                  className={`max-w-full text-left font-semibold ${WHOLE_ROW}`}
                  onClick={() => {
                    onOpen(alert.account);
                  }}
                >
                  <AccountName account={account} />
                </button>
              </News>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <section aria-label={t("alerts.title")} className={`isolate ${several ? "mb-1.5" : ""}`}>
      <div className={`${CARD} flex items-center gap-3.5 py-3 pr-1.5 pl-4 hover:bg-raised`}>
        {/* The edge of the cards that wait below. */}
        {several && (
          <span
            aria-hidden="true"
            className="absolute inset-x-3 -bottom-1.5 -z-10 h-6 rounded-lg border border-line bg-side"
          />
        )}
        <News alert={last.alert} account={last.account} now={now}>
          <button
            type="button"
            aria-expanded={several ? false : undefined}
            className={`max-w-full text-left font-semibold ${WHOLE_ROW}`}
            onClick={
              several
                ? toggle
                : () => {
                    onOpen(last.alert.account);
                  }
            }
          >
            <AccountName account={last.account} />
            {several && (
              <span className="sr-only">{`, ${t("alerts.all", { count: known.length })}`}</span>
            )}
          </button>
        </News>
        {several ? (
          <span
            aria-hidden="true"
            className="mr-2.5 flex items-center gap-2 text-xs whitespace-nowrap text-muted"
          >
            {t("alerts.more", { count: known.length - 1 })}
            <ChevronDown size={16} />
          </span>
        ) : (
          <Button
            look="plain"
            className="relative z-10 w-9 px-0!"
            aria-label={t("alerts.dismiss")}
            title={t("alerts.dismiss")}
            onClick={dismiss}
          >
            <X aria-hidden="true" size={16} />
          </Button>
        )}
      </div>
    </section>
  );
}

/** The inside of one card. Its child is the button with the name of the account. */
function News({
  alert,
  account,
  now,
  children,
}: {
  alert: AlertView;
  account: AccountView;
  now: number;
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const sentence = useSentence();
  const [Icon, color] = LOOKS[alert.kind];
  return (
    <>
      <span
        aria-hidden="true"
        className={`grid size-9 shrink-0 place-items-center rounded-full bg-raised ${color}`}
      >
        <Icon size={17} />
      </span>
      <div className="min-w-0 flex-1" data-account-alert={account.id}>
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          {children}
          <span className="text-xs text-muted">
            {t("fresh.ago", { age: formatDuration(now - alert.at, i18n.language) })}
          </span>
        </div>
        <p className="leading-snug">{sentence(alert)}</p>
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
