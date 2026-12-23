import { useTranslation } from "react-i18next";

import type { AlertView } from "../generated/AlertView";
import type { Overview } from "../generated/Overview";
import type { WindowName } from "../generated/WindowName";
import { dismissAlerts } from "../ipc";
import { formatDuration } from "../time";
import { AccountName } from "./quota";
import { Button, Section } from "./ui";

const SHOWN = 6;
const COLOR = {
  used: "text-warn",
  exhausted: "text-exhausted",
  reset: "text-ok",
  signedOut: "text-critical",
  failing: "text-critical",
};

interface Props {
  overview: Overview;
  now: number;
  onOpen: (id: string) => void;
}

/** What happened since the user last dismissed it. Each line opens its account. */
export function Alerts({ overview: { alerts, accounts }, now, onOpen }: Props) {
  const { t, i18n } = useTranslation();
  const sentence = useSentence();
  if (alerts.length === 0) return null;
  return (
    <Section
      wide
      title={t("alerts.title")}
      action={
        <Button
          look="plain"
          className="-mr-3"
          onClick={() => void dismissAlerts().catch(() => undefined)}
        >
          {t("alerts.dismiss")}
        </Button>
      }
    >
      <ul className="flex flex-col gap-2.5">
        {alerts.slice(0, SHOWN).map((alert) => {
          const account = accounts.find(({ id }) => id === alert.account);
          if (account === undefined) return null;
          return (
            <li
              key={`${alert.account} ${alert.kind} ${String(alert.at)} ${sentence(alert)}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-0.5"
            >
              <button
                type="button"
                className="max-w-full cursor-pointer text-left font-semibold hover:underline"
                onClick={() => {
                  onOpen(alert.account);
                }}
              >
                <AccountName account={account} />
              </button>
              <span className={COLOR[alert.kind]}>{sentence(alert)}</span>
              <span className="ml-auto text-xs text-muted">
                {t("fresh.ago", { age: formatDuration(now - alert.at, i18n.language) })}
              </span>
            </li>
          );
        })}
      </ul>
      {alerts.length > SHOWN && (
        <p className="text-muted">{t("notice.more", { count: alerts.length - SHOWN })}</p>
      )}
    </Section>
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
    return t(`notice.${kind}`, { percent, limit: group === null ? name : `${name} (${group})` });
  };
}
