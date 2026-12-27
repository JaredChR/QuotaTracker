import { CircleCheck, TrendingDown } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { HistoryView } from "../generated/HistoryView";
import type { LimitView } from "../generated/LimitView";
import type { QuotaView } from "../generated/QuotaView";
import { type Step, bucketsOf, isToday, withoutEmptyStart } from "../insights";
import { limitHistory, listLimits } from "../ipc";
import { formatClock, nearDay } from "../time";
import { type Column, Columns } from "./Columns";
import { useLimitName, useOutlook } from "./quota";
import { CARD, Choice, FormError, Segments } from "./ui";

const STEPS = ["day", "week", "month"] as const satisfies Step[];

/** What the recorded values say about each limit of one account. It never has the ones of another account. */
export function useLimits(
  { id, observedAt, windows }: AccountView,
  now: number,
): { limits: LimitView[] | "failed" | undefined; stale: boolean } {
  // Reading a long history takes a while, so it is not done each minute.
  const age = Math.floor(now / 600_000);
  // observedAt is the oldest reading. Other limits can change independently.
  const reading = JSON.stringify([id, observedAt, windows.map((q) => [q.id, q.left, q.reset?.at])]);
  const [result, setResult] = useState<{
    id: string;
    reading: string;
    limits: LimitView[] | "failed";
  }>();
  useEffect(() => {
    let current = true;
    listLimits(id).then(
      (all) => {
        if (current)
          setResult({ id, reading, limits: all.filter((limit) => limit.account === id) });
      },
      () => {
        if (current) setResult({ id, reading, limits: "failed" });
      },
    );
    return () => {
      current = false;
    };
    // A new value adds to the history, and the estimate gets old.
  }, [id, reading, age]);
  // The past does not change with a new value, so the chart stays while the limits are read again. The estimates do.
  return {
    limits: result?.id === id ? result.limits : undefined,
    stale: result?.reading !== reading,
  };
}

/** The use of one limit over time. */
export function AccountHistory({
  active,
  limits,
  stale,
  account: {
    summary: { window: decides },
    windows,
  },
  now,
}: {
  active: boolean;
  limits: ReturnType<typeof useLimits>["limits"];
  /** There is a newer value than the one of the estimates. */
  stale: boolean;
  account: AccountView;
  now: number;
}) {
  const { t } = useTranslation();
  const nameOf = useLimitName();
  const [chosen, setChosen] = useState<string>();
  const [step, setStep] = useState<Step>("day");
  const [result, setResult] = useState<{
    limit: LimitView;
    history: HistoryView | "failed";
  }>();
  const known = typeof limits === "object" ? limits : [];
  const limit =
    known.find(({ window }) => window === chosen) ??
    known.find(({ window }) => window === decides) ??
    known[0];
  // The chart of the same limit stays until the next one is ready, so it does not blink or lose the focus.
  const same =
    result && result.limit.account === limit?.account && result.limit.window === limit.window;
  const history = same ? result.history : undefined;
  // Each refresh supplies new limit objects. Revisiting a tab with unchanged
  // readings can reuse its chart; a hidden tab waits until it is visible.
  const fresh = result?.limit === limit;
  useEffect(() => {
    if (!active || !limit || fresh) return;
    let current = true;
    limitHistory(limit.account, limit.window).then(
      (value) => {
        if (current) setResult({ limit, history: value });
      },
      () => {
        if (current) setResult({ limit, history: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, [active, limit, fresh]);
  if (limits === undefined) return null;
  if (limits === "failed") return <FormError text={t("error.history")} />;
  if (limit === undefined) return <p className="text-muted">{t("insights.noHistory")}</p>;
  return (
    <>
      {known.length > 1 && (
        <Choice
          hidden
          label={t("insights.limit")}
          value={limit.window}
          options={known.map((l) => [l.window, nameOf(l)])}
          onChange={setChosen}
        />
      )}
      {history === "failed" ? (
        <FormError text={t("error.history")} />
      ) : (
        history !== undefined && (
          <Use
            limit={limit}
            history={history}
            now={now}
            quota={stale ? undefined : windows.find((q) => q.id === limit.window)}
            step={step}
            onStep={setStep}
          />
        )
      )}
    </>
  );
}

function Use({
  limit,
  history,
  now,
  quota,
  step,
  onStep,
}: {
  limit: LimitView;
  history: HistoryView;
  now: number;
  quota: QuotaView | undefined;
  step: Step;
  onStep: (step: Step) => void;
}) {
  const { t, i18n } = useTranslation();
  const outlookOf = useOutlook(now);
  const percent = (value: number) => t("insights.percent", { percent: Math.round(value) });
  const date = new Intl.DateTimeFormat(i18n.language, {
    timeZone: "UTC",
    ...(step === "month"
      ? ({ month: "short", year: "2-digit" } as const)
      : ({ day: "numeric", month: "short" } as const)),
  });
  const buckets = bucketsOf(history.days, step, now);
  const times = buckets.reduce((sum, bucket) => sum + bucket.exhausted, 0);
  const use = withoutEmptyStart(buckets).map(({ start, used, exhausted }): Column => ({
    key: start,
    label: isToday(start, step, now) ? nearDay(0, i18n.language) : date.format(start),
    value: used,
    text: [
      used === null ? t("insights.noData") : percent(used),
      ...(exhausted > 0 ? [t("insights.times", { count: exhausted })] : []),
    ].join(", "),
  }));
  const highest = use.reduce<Column | undefined>(
    (best, column) => (column.value !== null && column.value >= (best?.value ?? 0) ? column : best),
    undefined,
  );
  const every = Math.ceil(use.length / 5);

  const total = history.hours.reduce((sum, value) => sum + value, 0);
  const shares = history.hours.map((value) => (total > 0 ? (value / total) * 100 : 0));
  const top = Math.max(0, ...shares);
  const hourOf = (hour: number) => formatClock(hour * 60, i18n.language, true);
  // A round number above the highest column, so that the axis can be read.
  const ceiling = Math.max(10, Math.ceil(top / 10) * 10);
  const outlook = outlookOf(limit.projection, quota);
  const OutlookIcon = outlook?.warn === true ? TrendingDown : CircleCheck;
  return (
    <>
      <div className={CARD}>
        <dl className="grid grid-cols-3 divide-x divide-line">
          <Fact
            name={t("insights.highest")}
            value={highest === undefined ? undefined : percent(highest.value ?? 0)}
            note={highest?.label}
          />
          <Fact
            name={t("insights.exhausted")}
            value={
              times > 0
                ? t("insights.timesOnly", { count: times })
                : highest === undefined
                  ? undefined
                  : t("insights.never")
            }
            note={t(`insights.period.${step}`, { count: buckets.length })}
          />
          <Fact
            name={t("insights.peakHour")}
            value={total > 0 ? hourOf(shares.indexOf(top)) : undefined}
            note={t("insights.ofUse", { percent: percent(top) })}
          />
        </dl>
        {outlook !== undefined && (
          <div className="flex items-start gap-2.5 px-3.5 py-3">
            <OutlookIcon
              aria-hidden="true"
              size={17}
              className={`mt-0.5 shrink-0 ${outlook.warn ? "text-warn" : "text-ok"}`}
            />
            <div className="min-w-0">
              <p className="text-xs text-muted">{t("insights.pace")}</p>
              <p className="font-semibold">{outlook.title}</p>
              {outlook.note !== undefined && <p className="text-muted">{outlook.note}</p>}
            </div>
          </div>
        )}
      </div>
      <Columns
        title={t("insights.useTitle")}
        action={
          <Segments
            hidden
            label={t("insights.step")}
            value={step}
            options={STEPS.map((s) => [s, t(`insights.steps.${s}`)])}
            onChange={onStep}
          />
        }
        heading={t(`insights.steps.${step}`)}
        columns={use}
        main={highest?.key}
        max={100}
        scale={[percent(100), percent(50), percent(0)]}
        labelled={(index) => (use.length - 1 - index) % every === 0}
      />
      {total > 0 && (
        <Columns
          title={t("insights.hoursTitle")}
          action={<span className="text-xs text-muted">{t("insights.hoursHelp")}</span>}
          heading={t("insights.hour")}
          columns={shares.map((value, hour) => ({
            key: hour,
            label: hourOf(hour),
            value,
            text: percent(value),
          }))}
          main={shares.indexOf(top)}
          max={ceiling}
          scale={[percent(ceiling), percent(ceiling / 2), percent(0)]}
          labelled={(index) => index % 6 === 0}
        />
      )}
    </>
  );
}

/** One number with what it is about. */
function Fact({
  name,
  value,
  note,
}: {
  name: string;
  value: string | undefined;
  note: string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0 px-3.5 py-3">
      <dt className="text-xs text-muted">{name}</dt>
      {value === undefined ? (
        <dd className="leading-7 text-muted first-letter:uppercase">{t("insights.noData")}</dd>
      ) : (
        <>
          <dd className="font-display text-quota leading-7 font-semibold">{value}</dd>
          <dd className="text-xs text-muted">{note}</dd>
        </>
      )}
    </div>
  );
}
