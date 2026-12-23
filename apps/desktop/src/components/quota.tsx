import {
  BadgeCheck,
  Ban,
  Calculator,
  Clock,
  HardDrive,
  PencilLine,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { FreshnessView } from "../generated/FreshnessView";
import type { QuotaView } from "../generated/QuotaView";
import type { SourceView } from "../generated/SourceView";
import type { WindowName } from "../generated/WindowName";
import { type Level, connectionOf, levelOf, providerName } from "../model";
import { formatDuration, formatMoment } from "../time";
import { ProviderLogo } from "./ProviderLogo";
import { Button } from "./ui";

const TEXT: Record<Level, string> = {
  ok: "",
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

/** The bar shows what is left, as the text does. It is decoration: `QuotaText` always says the same in words. */
export function QuotaBar({ left }: { left: number | null }) {
  const level = levelOf(left);
  if (left === null || level === "unknown")
    return <div aria-hidden="true" className="quota-unknown-bar h-1.5 rounded-full" />;
  const width = Math.min(100, Math.max(0, left));
  return (
    <div aria-hidden="true" className="quota-bar h-1.5 overflow-hidden rounded-full bg-raised">
      <div
        className={`quota-fill h-full rounded-full ${width > 0 ? "min-w-1.5" : ""} ${FILL[level]}`}
        style={{ width: `${String(width)}%` }}
      />
    </div>
  );
}

export function useProviderName(): (provider: string) => string {
  const { t } = useTranslation();
  return (provider) => providerName(provider) ?? t("provider.other");
}

/** An account in a list, with the logo of its provider. */
export function AccountName({ account }: { account: Pick<AccountView, "provider" | "alias"> }) {
  const providerOf = useProviderName();
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <ProviderLogo provider={account.provider} size="small" />
      <span className="min-w-0 break-words">
        <span className="sr-only">{`${providerOf(account.provider)} `}</span>
        {account.alias}
      </span>
    </span>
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
  short = false,
}: {
  quota: Pick<QuotaView, "reset" | "notStarted">;
  now: number;
  /** Shows an icon instead of the words, which screen readers still read. */
  short?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { reset, notStarted } = quota;
  if (reset === null) return t(notStarted ? "reset.notStarted" : "reset.unknown");
  if (reset.at <= now) return t("reset.passed");
  const duration = formatDuration(reset.at - now, i18n.language);
  const text = t(reset.approximate ? "reset.about" : "reset.in", { duration });
  return (
    <time
      dateTime={new Date(reset.at).toISOString()}
      title={formatMoment(reset.at, now, i18n.language)}
    >
      {short ? (
        <>
          <span aria-hidden="true" className="flex items-center gap-1">
            <RotateCcw size={11} />
            {reset.approximate ? `~${duration}` : duration}
          </span>
          <span className="sr-only">{text}</span>
        </>
      ) : (
        text
      )}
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
        <span className="inline-block first-letter:uppercase">{t("fresh.stale", { age })}</span>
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

function QuotaLine({ quota, now }: { quota: QuotaView; now: number }) {
  const nameOf = useWindowName();
  return (
    <li className="flex flex-col gap-1.5">
      {quota.group !== null && <span className="text-xs text-muted">{quota.group}</span>}
      <div className="flex flex-wrap items-center gap-x-2.5">
        <span>{nameOf(quota.name)}</span>
        {/* Without a value, the age below already says why. */}
        {quota.left !== null && (
          <span className="text-xs text-muted">
            <ResetCountdown quota={quota} now={now} short />
          </span>
        )}
        <span className="ml-auto">
          <QuotaText left={quota.left} />
        </span>
      </div>
      <QuotaBar left={quota.left} />
    </li>
  );
}

/** What went wrong in the last sync. The last values stay on screen with their age. */
export function SyncProblemText({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  if (account.error === null) return null;
  return (
    <p className="flex items-start gap-1.5 text-critical">
      <TriangleAlert aria-hidden="true" size={14} className="mt-0.75 shrink-0" />
      {t(`problem.${account.error}`)}
    </p>
  );
}

interface AccountCardProps {
  account: AccountView;
  now: number;
  /** Makes the whole card open the account. */
  onOpen?: ((id: string) => void) | undefined;
}

export function AccountCard({ account, now, onOpen }: AccountCardProps) {
  const { t } = useTranslation();
  const providerOf = useProviderName();
  const connection = connectionOf(account.provider);
  // Alone on its page, the card comes right after the title.
  const Heading = onOpen === undefined ? "h2" : "h3";
  return (
    <article
      className={`relative flex flex-col gap-3.5 rounded-xl border border-line bg-card p-4 ${onOpen === undefined ? "" : " focus-within:border-line-strong hover:border-line-strong"}`}
      aria-labelledby={`account-${account.id}`}
    >
      <div className="flex items-center gap-3">
        <ProviderLogo provider={account.provider} />
        <div className="min-w-0 flex-1 leading-tight">
          <Heading id={`account-${account.id}`} className="line-clamp-2 font-semibold break-words">
            {onOpen === undefined ? (
              account.alias
            ) : (
              <button
                type="button"
                className="cursor-pointer text-left after:absolute after:inset-0 after:rounded-xl"
                onClick={() => {
                  onOpen(account.id);
                }}
              >
                {account.alias}
              </button>
            )}
          </Heading>
          <p className="mt-0.5 text-[13px] text-muted">{providerOf(account.provider)}</p>
        </div>
      </div>
      {account.windows.length > 0 ? (
        <ul className="flex flex-col gap-3">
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
          <div className="relative z-10">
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
      <div className="mt-auto flex flex-wrap items-center gap-x-3 text-xs text-muted">
        <span className="inline-block first-letter:uppercase">
          <FreshnessBadge freshness={account.freshness} observedAt={account.observedAt} now={now} />
        </span>
        {account.source !== "official" && <SourceBadge source={account.source} />}
        {account.paused && <span>{t("account.paused")}</span>}
      </div>
    </article>
  );
}

/** Every account, in the order in which the core sorted them. */
export function AccountGrid({
  accounts,
  now,
  onOpen,
}: {
  accounts: AccountView[];
  now: number;
  onOpen?: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] gap-3">
      {accounts.map((account) => (
        <AccountCard key={account.id} account={account} now={now} onOpen={onOpen} />
      ))}
    </div>
  );
}
