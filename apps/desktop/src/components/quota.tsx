import {
  BadgeCheck,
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
import { type Level, levelOf, problemOf, providerName } from "../model";
import { formatDuration, formatMoment } from "../time";
import { ProviderLogo } from "./ProviderLogo";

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
export function QuotaBar({
  left,
  decides = true,
  quiet = false,
}: {
  left: number | null;
  /** Without it, another limit stops the account first, and this one only shows a colour to warn. */
  decides?: boolean;
  /** It cannot be used anyway, so it never shows a colour. */
  quiet?: boolean;
}) {
  const level = levelOf(left);
  if (left === null || level === "unknown")
    return <div aria-hidden="true" className="quota-unknown-bar h-1.5 rounded-full" />;
  const width = Math.min(100, Math.max(0, left));
  return (
    <div aria-hidden="true" className="quota-bar h-1.5 overflow-hidden rounded-full bg-raised">
      <div
        className={`quota-fill h-full ${width > 0 ? "min-w-0.5" : ""} ${quiet || (!decides && level === "ok") ? "bg-line-strong" : FILL[level]}`}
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

const LINE = "min-h-6.5 leading-6.5 whitespace-nowrap";

/** Rounds down, so that the text never promises more than there is, and 0 is only for "used up". */
export function QuotaText({
  left,
  size,
  quiet = false,
}: {
  left: number | null;
  /** In a table: the number that decides is large, and the others are only a number. */
  size?: "large" | "small";
  quiet?: boolean;
}) {
  const { t } = useTranslation();
  const level = levelOf(left);
  if (left === null || level === "unknown")
    return <span className={`${LINE} text-muted`}>{t("quota.unknown")}</span>;
  if (level === "exhausted")
    return <span className={`${LINE} font-semibold text-exhausted`}>{t("quota.exhausted")}</span>;
  const text = left < 1 ? t("quota.almostNone") : t("quota.left", { percent: Math.floor(left) });
  if (size === undefined)
    return <span className={`${LINE} font-semibold ${TEXT[level]}`}>{text}</span>;
  const [number, ...words] = text.split(" ");
  return (
    <span className={`${LINE} ${quiet || level === "ok" ? "" : TEXT[level]}`}>
      <span aria-hidden="true">
        {size === "large" ? (
          <>
            <span className="font-display text-quota leading-7 font-semibold">{number}</span>
            <span className="text-xs">{` ${words.join(" ")}`}</span>
          </>
        ) : (
          <span className={`leading-7 ${quiet || level === "ok" ? "text-muted" : ""}`}>
            {number}
          </span>
        )}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** A limit with its name in full, such as "Weekly limit". */
export function useLimitName(): (limit: Pick<QuotaView, "name" | "group">) => string {
  const { t, i18n } = useTranslation();
  return ({ name, group }) => {
    const limit =
      name.kind === "rolling"
        ? t("table.hours", { duration: formatDuration(name.minutes * 60_000, i18n.language) })
        : name.kind === "other"
          ? name.label
          : t(`table.${name.kind}`);
    return group === null ? limit : `${limit} (${group})`;
  };
}

/** When a used up account can be used again. */
export function BackAt({ account, now }: { account: AccountView; now: number }) {
  const { t, i18n } = useTranslation();
  const at = account.summary.resetsAt;
  if (levelOf(account.summary.left) !== "exhausted" || at === null || at <= now) return null;
  return (
    <p>
      <span className="inline-block font-semibold text-text">
        {t("overview.back", { duration: formatDuration(at - now, i18n.language) })}
      </span>{" "}
      <span className="inline-block text-muted first-letter:uppercase">
        {formatMoment(at, now, i18n.language)}
      </span>
    </p>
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
  short,
}: {
  quota: Pick<QuotaView, "reset" | "notStarted">;
  now: number;
  /** An icon instead of the words, which screen readers still read, and the time left or the moment. */
  short?: "time" | "moment";
}) {
  const { t, i18n } = useTranslation();
  const { reset, notStarted } = quota;
  if (reset === null) return t(notStarted ? "reset.notStarted" : "reset.unknown");
  if (reset.at <= now) return t("reset.passed");
  const duration = formatDuration(reset.at - now, i18n.language);
  const moment = formatMoment(reset.at, now, i18n.language);
  const near = formatMoment(reset.at, now, i18n.language, true);
  const text = t(reset.approximate ? "reset.about" : "reset.in", { duration });
  return (
    <time dateTime={new Date(reset.at).toISOString()} title={moment}>
      {short === undefined ? (
        text
      ) : (
        <>
          <span aria-hidden="true" className="flex items-center gap-1 whitespace-nowrap">
            <RotateCcw size={11} className={short === "moment" ? "max-sm:hidden" : ""} />
            {short === "moment" ? near : reset.approximate ? `~${duration}` : duration}
          </span>
          <span className="sr-only">{text}</span>
        </>
      )}
    </time>
  );
}

/** In a list the heading already says "resets", so only the time left is shown, or the moment for a used up limit. */
export function ResetCell({ quota, now }: { quota: QuotaView; now: number }) {
  const { t, i18n } = useTranslation();
  const { reset, left } = quota;
  if (reset === null || reset.at <= now)
    return (
      <span className="inline-block text-muted first-letter:uppercase">
        <ResetCountdown quota={quota} now={now} />
      </span>
    );
  const duration = formatDuration(reset.at - now, i18n.language);
  const kind = reset.approximate ? "about" : "in";
  return (
    <time
      dateTime={new Date(reset.at).toISOString()}
      title={formatMoment(reset.at, now, i18n.language)}
    >
      <span aria-hidden="true" className="inline-block first-letter:uppercase">
        {left === 0
          ? formatMoment(reset.at, now, i18n.language, true)
          : t(`list.${kind}`, { duration })}
      </span>
      <span className="sr-only">{t(`reset.${kind}`, { duration })}</span>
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
      <span className="flex items-center justify-end gap-1.5 text-warn md:whitespace-nowrap">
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

/** What went wrong in the last sync. The last values stay on screen with their age. */
export function SyncProblemText({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  if (account.error === null) return null;
  return (
    <p className="flex items-start gap-1.5 text-critical">
      <TriangleAlert aria-hidden="true" size={14} className="mt-0.75 shrink-0" />
      {t(`problem.${problemOf(account.error, account.provider)}`)}
    </p>
  );
}

/** Below the name of an account: its provider and the age of its values. */
export function AccountNote({ account, now }: { account: AccountView; now: number }) {
  const { t } = useTranslation();
  const providerOf = useProviderName();
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-muted">
      <span>{providerOf(account.provider)}</span>
      <span className="inline-block first-letter:uppercase">
        <FreshnessBadge freshness={account.freshness} observedAt={account.observedAt} now={now} />
      </span>
      {account.paused && <span>{t("account.paused")}</span>}
    </div>
  );
}

/** The limits of one account, large enough to be the first thing on its page. */
export function AccountLimits({ account, now }: { account: AccountView; now: number }) {
  const { t } = useTranslation();
  const nameOf = useLimitName();
  return (
    <div className="flex flex-col gap-4 border-t border-line pt-6">
      <SyncProblemText account={account} />
      <div className="text-sm empty:hidden">
        <BackAt account={account} now={now} />
      </div>
      {account.windows.length > 0 ? (
        <ul className="flex flex-col">
          {account.windows.map((quota) => (
            <li
              key={quota.id}
              className="flex flex-col gap-2.5 border-line py-4 first:pt-0 last:pb-0 not-first:border-t"
            >
              <div className="flex flex-wrap items-end justify-between gap-x-4">
                <div>
                  <p className="text-sm font-semibold">{nameOf(quota)}</p>
                  <p className="text-muted">
                    <span className="inline-block first-letter:uppercase">
                      {quota.left !== null && <ResetCountdown quota={quota} now={now} />}
                    </span>
                  </p>
                </div>
                <span className="font-display text-[26px] leading-tight">
                  <QuotaText left={quota.left} />
                </span>
              </div>
              <QuotaBar left={quota.left} />
            </li>
          ))}
        </ul>
      ) : (
        account.error === null && <p className="max-w-prose text-muted">{t("account.noData")}</p>
      )}
    </div>
  );
}
