import {
  BadgeCheck,
  Calculator,
  Clock,
  HardDrive,
  Pause,
  PencilLine,
  RotateCcw,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { FreshnessView } from "../generated/FreshnessView";
import type { LimitView } from "../generated/LimitView";
import type { ProjectionView } from "../generated/ProjectionView";
import type { QuotaView } from "../generated/QuotaView";
import type { SourceView } from "../generated/SourceView";
import type { WindowName } from "../generated/WindowName";
import { type Level, levelOf, problemOf, providerName } from "../model";
import { formatDuration, formatEstimate, formatEstimates, formatMoment } from "../time";
import { ProviderLogo } from "./ProviderLogo";
import { CARD } from "./ui";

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
        className={`quota-fill h-full ${width > 0 ? "min-w-0.5" : ""} ${FILL[level]}`}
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
  large = false,
}: {
  left: number | null;
  /** In a list the number stands out, and the word next to it is small. */
  large?: boolean;
}) {
  const { t } = useTranslation();
  const level = levelOf(left);
  if (left === null || level === "unknown")
    return <span className={`${LINE} text-muted`}>{t("quota.unknown")}</span>;
  if (level === "exhausted")
    return <span className={`${LINE} font-semibold text-exhausted`}>{t("quota.exhausted")}</span>;
  const text = left < 1 ? t("quota.almostNone") : t("quota.left", { percent: Math.floor(left) });
  if (!large) return <span className={`${LINE} font-semibold ${TEXT[level]}`}>{text}</span>;
  const [number, ...words] = text.split(" ");
  return (
    <span className={`${LINE} ${TEXT[level]}`}>
      <span aria-hidden="true">
        <span className="font-display text-quota leading-7 font-semibold">{number}</span>
        <span className="text-xs">{` ${words.join(" ")}`}</span>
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

export function useWindowName(): (name: WindowName) => string {
  const { t, i18n } = useTranslation();
  return (name) => {
    switch (name.kind) {
      case "rolling":
        return name.minutes % 60 === 0
          ? t("window.hours", { count: name.minutes / 60 })
          : formatDuration(name.minutes * 60_000, i18n.language);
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
  return (
    <time
      dateTime={new Date(reset.at).toISOString()}
      title={formatMoment(reset.at, now, i18n.language)}
    >
      {t(reset.approximate ? "reset.about" : "reset.in", {
        duration: formatDuration(reset.at - now, i18n.language),
      })}
    </time>
  );
}

/** The exact moment of a reset, for the button that covers a row: nothing below it can have a tooltip of its own. */
export function useResetHint(now: number): (quota: QuotaView | undefined) => string | undefined {
  const { t, i18n } = useTranslation();
  return (quota) => {
    const at = quota?.reset?.at;
    if (at === undefined || at <= now) return undefined;
    return t("reset.at", { moment: formatMoment(at, now, i18n.language) });
  };
}

/**
 * The reset in a list, inside a container. A wide list has a heading that says "resets", so only the time left is
 * shown, or the moment for a used up limit. Without the heading, and for screen readers, it is a full sentence.
 */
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
  const moment = formatMoment(reset.at, now, i18n.language, true);
  const kind = reset.approximate ? "about" : "in";
  return (
    <time dateTime={new Date(reset.at).toISOString()}>
      <span aria-hidden="true" className="inline-block first-letter:uppercase @max-3xl:hidden">
        {left === 0 ? moment : t(`list.${kind}`, { duration })}
      </span>
      <span className="inline-block first-letter:uppercase @3xl:sr-only">
        {left === 0 ? t("list.back", { moment }) : t(`reset.${kind}`, { duration })}
      </span>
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

/** What is out of the ordinary in a row, and nothing when all is well. */
export function RowNotes({ id, account, now }: { id: string; account: AccountView; now: number }) {
  const { t } = useTranslation();
  const { freshness, source } = account;
  return (
    <div
      id={id}
      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted empty:hidden"
    >
      <SyncProblemText account={account} />
      {freshness !== "fresh" && (
        <span className="inline-block first-letter:uppercase">
          <FreshnessBadge freshness={freshness} observedAt={account.observedAt} now={now} />
        </span>
      )}
      {source !== "official" && <SourceBadge source={source} />}
      {account.paused && (
        <span className="flex items-center gap-1.5">
          <Pause aria-hidden="true" size={14} />
          {t("account.paused")}
        </span>
      )}
    </div>
  );
}

/** The limit that stops an account first, the models it is about, and whether some other limit is unknown. */
export function DecidingLimit({
  quota,
  incomplete,
}: {
  quota: QuotaView | undefined;
  incomplete: boolean;
}) {
  const { t } = useTranslation();
  const nameOf = useWindowName();
  if (quota === undefined) return null;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 text-sm leading-snug wrap-anywhere">
      <span className="font-medium">{nameOf(quota.name)}</span>
      {quota.group !== null && <span className="text-xs text-muted">{quota.group}</span>}
      {incomplete && <span className="text-xs text-muted">{t("list.incomplete")}</span>}
    </span>
  );
}

interface Outlook {
  /** The answer in a few words. */
  title: string;
  note: string | undefined;
  /** It may not last. */
  warn: boolean;
}

/** Whether a limit lasts until its reset, if the use of now goes on. `undefined` when nobody can say. */
export function useOutlook(
  now: number,
): (projection: ProjectionView, quota: QuotaView | undefined) => Outlook | undefined {
  const { t, i18n } = useTranslation();
  return (projection, quota) => {
    if (
      !quota ||
      quota.left === null ||
      quota.left === 0 ||
      quota.notStarted ||
      (quota.reset !== null && quota.reset.at <= now)
    )
      return undefined;
    if (projection.kind === "unknown") return undefined;
    if (projection.kind === "lasts") {
      const { left } = projection;
      const tight = left !== null && left < 10;
      return {
        title: t(tight ? "insights.outlook.tight" : "insights.outlook.lasts"),
        note:
          left === null
            ? undefined
            : tight
              ? t("insights.outlook.tightNote")
              : // Rounded down, so that it never promises more.
                t("insights.outlook.left", { percent: Math.floor(left / 5) * 5 }),
        warn: false,
      };
    }
    // A projection can expire between two history refreshes.
    if (projection.from <= now) return undefined;
    if (projection.to === null) {
      const from = formatEstimate(projection.from, now, i18n.language);
      return {
        title: t("insights.outlook.maybe"),
        note: t("insights.outlook.maybeNote", { from }),
        warn: true,
      };
    }
    const [from, to] = formatEstimates(projection.from, projection.to, now, i18n.language);
    return {
      title: t("insights.outlook.runsOut"),
      note:
        from === to
          ? t("insights.outlook.moment", { from })
          : t("insights.outlook.between", { from, to }),
      warn: true,
    };
  };
}

/** Every limit of one account: what is left, when it comes back, and a warning if it may not last. */
export function AccountLimits({
  account,
  limits,
  now,
}: {
  account: AccountView;
  /** What the history says about each one, once it is read. */
  limits: LimitView[];
  now: number;
}) {
  const { t } = useTranslation();
  const nameOf = useLimitName();
  const outlookOf = useOutlook(now);
  if (account.windows.length === 0)
    return account.error === null && <p className="text-muted">{t("account.noData")}</p>;
  return (
    <ul className={CARD}>
      {account.windows.map((quota) => {
        const known = limits.find(({ window }) => window === quota.id);
        const outlook = known && outlookOf(known.projection, quota);
        return (
          <li key={quota.id} className="flex flex-col gap-2 px-4 py-3.5">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="min-w-0 font-medium">{nameOf(quota)}</h2>
              <QuotaText left={quota.left} large />
            </div>
            <QuotaBar left={quota.left} />
            <LimitReset quota={quota} now={now} />
            {outlook?.warn === true && (
              <p className="flex items-start gap-1.5 text-xs text-warn">
                <TrendingDown aria-hidden="true" size={14} className="mt-0.5 shrink-0" />
                <span>
                  <span className="font-semibold">{outlook.title}.</span> {outlook.note}
                </span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The moment of a reset at the left and the time until it at the right. */
function LimitReset({ quota, now }: { quota: QuotaView; now: number }) {
  const { t, i18n } = useTranslation();
  const { reset } = quota;
  if (reset === null || reset.at <= now)
    return (
      <p className="text-xs text-muted first-letter:uppercase">
        <ResetCountdown quota={quota} now={now} />
      </p>
    );
  const duration = formatDuration(reset.at - now, i18n.language);
  const moment = formatMoment(reset.at, now, i18n.language);
  const kind = reset.approximate ? "about" : "in";
  return (
    <p className="text-xs text-muted">
      <span className="sr-only">{`${t(`reset.${kind}`, { duration })}, ${moment}`}</span>
      <span aria-hidden="true" className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5">
          <RotateCcw size={13} />
          <span className="inline-block first-letter:uppercase">{moment}</span>
        </span>
        {t(`list.${kind}`, { duration })}
      </span>
    </p>
  );
}
