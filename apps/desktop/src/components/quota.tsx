import {
  BadgeCheck,
  Ban,
  Calculator,
  Clock,
  HardDrive,
  PencilLine,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { FreshnessView } from "../generated/FreshnessView";
import type { QuotaView } from "../generated/QuotaView";
import type { SourceView } from "../generated/SourceView";
import type { WindowName } from "../generated/WindowName";
import { type Level, connectionOf, levelOf } from "../model";
import { formatDuration, formatMoment } from "../time";
import { Button, Section } from "./console";

const TEXT: Record<Level, string> = {
  ok: "text-ok",
  warn: "text-warn",
  critical: "text-critical",
  exhausted: "text-exhausted",
  unknown: "text-unknown",
};
const FILL: Record<Exclude<Level, "unknown">, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  critical: "bg-critical",
  exhausted: "bg-exhausted",
};

/** The bar fills with the used share. It is decoration: `QuotaText` always says the same in words. */
export function QuotaBar({ left }: { left: number | null }) {
  const level = levelOf(left);
  if (left === null || level === "unknown")
    return <div aria-hidden="true" className="quota-unknown-bar h-2" />;
  const used = Math.min(100, Math.max(0, 100 - left));
  return (
    <div aria-hidden="true" className="quota-bar h-2 overflow-hidden bg-raised">
      <div className={`quota-fill h-full ${FILL[level]}`} style={{ width: `${String(used)}%` }} />
    </div>
  );
}

/** Rounds down, so that the text never promises more than there is, and 0 is only for "used up". */
export function QuotaText({ left }: { left: number | null }) {
  const { t } = useTranslation();
  const level = levelOf(left);
  let text = t("quota.unknown");
  if (left !== null) {
    if (level === "exhausted") text = t("quota.exhausted");
    else if (left < 1) text = t("quota.almostNone");
    else text = t("quota.left", { percent: Math.floor(left) });
  }
  const Icon = level === "exhausted" ? Ban : TriangleAlert;
  return (
    <span
      className={`flex items-center justify-end gap-1.5 font-semibold whitespace-nowrap ${TEXT[level]}`}
    >
      {(level === "exhausted" || level === "critical" || level === "warn") && (
        <Icon aria-hidden="true" size={14} />
      )}
      {text}
    </span>
  );
}

export function useWindowName(): (name: WindowName) => string {
  const { t, i18n } = useTranslation();
  return (name) => {
    switch (name.kind) {
      case "rolling":
        return formatDuration(name.minutes * 60_000, i18n.language);
      case "weekly":
        return t("window.weekly");
      case "monthly":
        return t("window.monthly");
      case "other":
        return name.label;
    }
  };
}

export function ResetCountdown({
  quota,
  now,
}: {
  quota: Pick<QuotaView, "reset" | "notStarted">;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const { reset, notStarted } = quota;
  if (reset === null) return t(notStarted ? "reset.notStarted" : "reset.unknown");
  if (reset.at <= now) return t("reset.passed");
  const duration = formatDuration(reset.at - now, i18n.language);
  return (
    <time
      dateTime={new Date(reset.at).toISOString()}
      title={formatMoment(reset.at, now, i18n.language)}
    >
      {t(reset.approximate ? "reset.about" : "reset.in", { duration })}
    </time>
  );
}

export function FreshnessBadge({
  freshness,
  observedAt,
  now,
}: {
  freshness: FreshnessView;
  observedAt: number | null;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  if (freshness === "never" || observedAt === null)
    return <span className="text-muted">{t("fresh.never")}</span>;
  if (freshness === "expired") return <span className="text-muted">{t("fresh.expired")}</span>;
  // A clock that was moved back must not give a negative age.
  const elapsed = Math.max(0, now - observedAt);
  const recent = elapsed < 60_000;
  const age = formatDuration(elapsed, i18n.language);
  if (freshness === "stale")
    return (
      <span className="flex items-center gap-1.5 text-warn">
        <Clock aria-hidden="true" size={14} />
        {t("fresh.stale", { age })}
      </span>
    );
  return <span className="text-muted">{recent ? t("fresh.now") : t("fresh.ago", { age })}</span>;
}

const SOURCE_ICON = {
  official: BadgeCheck,
  local: HardDrive,
  estimated: Calculator,
  manual: PencilLine,
};

export function SourceBadge({ source }: { source: SourceView }) {
  const { t } = useTranslation();
  const Icon = SOURCE_ICON[source];
  return (
    <span className="flex items-center gap-1.5 text-muted">
      <Icon aria-hidden="true" size={14} />
      {t(`source.${source}`)}
    </span>
  );
}

export function QuotaLine({ quota, now }: { quota: QuotaView; now: number }) {
  const nameOf = useWindowName();
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-0.5">
      {quota.group !== null && <span className="basis-full text-muted">{quota.group}</span>}
      <span className="w-14 text-muted">{nameOf(quota.name)}</span>
      <div className="min-w-24 flex-1">
        <QuotaBar left={quota.left} />
      </div>
      <div className="w-28">
        <QuotaText left={quota.left} />
      </div>
      <span className="ml-auto w-44 text-right text-xs text-muted">
        <ResetCountdown quota={quota} now={now} />
      </span>
    </li>
  );
}

/** What went wrong in the last sync. The last values stay on screen with their age. */
export function SyncProblemText({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  if (account.error === null) return null;
  return (
    <p className="text-critical">
      <span aria-hidden="true">{"! "}</span>
      {t(`problem.${account.error}`)}
    </p>
  );
}

interface AccountRowProps {
  account: AccountView;
  now: number;
  /** Makes the name a button that opens the account. */
  onOpen?: ((id: string) => void) | undefined;
}

export function AccountRow({ account, now, onOpen }: AccountRowProps) {
  const { t } = useTranslation();
  const connection = connectionOf(account.provider);
  return (
    <article className="flex flex-wrap gap-x-5 gap-y-1.5" aria-labelledby={`account-${account.id}`}>
      <div className="flex max-w-full flex-[1_1_160px] flex-col items-start gap-0.5">
        <h3 id={`account-${account.id}`} className="max-w-full font-semibold break-words">
          {onOpen === undefined ? (
            account.alias
          ) : (
            <button
              type="button"
              className="max-w-full cursor-pointer text-left break-words hover:underline"
              onClick={() => {
                onOpen(account.id);
              }}
            >
              {account.alias}
            </button>
          )}
        </h3>
        <div className="flex flex-col text-xs">
          <FreshnessBadge freshness={account.freshness} observedAt={account.observedAt} now={now} />
          {account.source !== "official" && <SourceBadge source={account.source} />}
          {account.paused && <span className="text-muted">{t("account.paused")}</span>}
        </div>
      </div>
      <div className="flex min-w-0 flex-[999_1_300px] flex-col gap-1.5">
        {account.windows.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {account.windows.map((quota) => (
              <QuotaLine key={quota.id} quota={quota} now={now} />
            ))}
          </ul>
        ) : (
          account.error === null && <p className="text-muted">{t("account.noData")}</p>
        )}
        <SyncProblemText account={account} />
        {account.error === "auth_expired" &&
          onOpen !== undefined &&
          (connection === "browser" || connection === "key") && (
            <div>
              <Button
                aria-label={t(
                  connection === "browser" ? "account.signInAgainTo" : "account.replaceKeyOf",
                  { name: account.alias },
                )}
                onClick={() => {
                  onOpen(account.id);
                }}
              >
                {t(connection === "browser" ? "account.signInAgain" : "account.replaceKey")}
              </Button>
            </div>
          )}
      </div>
    </article>
  );
}

interface ProviderGroupProps {
  name: string;
  accounts: AccountView[];
  now: number;
  onOpen?: (id: string) => void;
}

export function ProviderGroup({ name, accounts, now, onOpen }: ProviderGroupProps) {
  return (
    <Section title={name}>
      {accounts.map((account) => (
        <AccountRow key={account.id} account={account} now={now} onOpen={onOpen} />
      ))}
    </Section>
  );
}
