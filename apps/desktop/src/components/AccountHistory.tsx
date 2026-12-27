import { CircleCheck, TrendingDown } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { HistoryView } from "../generated/HistoryView";
import type { LimitView } from "../generated/LimitView";
import { type Step, bucketsOf, isToday, withoutEmptyStart } from "../insights";
import { limitHistory, listLimits } from "../ipc";
import { formatClock, nearDay } from "../time";
import { type Column, Columns } from "./Columns";
import { useLimitName, useOutlook } from "./quota";
import { CARD, Choice, FormError, Segments } from "./ui";

const STEPS = ["day", "week", "month"] as const satisfies Step[];

/** What the recorded values say about each limit of one account. It never has the ones of another account. */
export function useLimits(
  { id, observedAt }: AccountView,
  now: number,
): LimitView[] | "failed" | undefined {
  // Reading a long history takes a while, so it is not done each minute.
  const age = Math.floor(now / 600_000);
  const [limits, setLimits] = useState<LimitView[] | "failed">();
  useEffect(() => {
    let current = true;
    listLimits(id).then(
      (all) => {
        if (current) setLimits(all.filter((limit) => limit.account === id));
      },
      () => {
        if (current) setLimits("failed");
      },
    );
    return () => {
      current = false;
    };
    // A new value adds to the history, and the estimate gets old.
  }, [id, observedAt, age]);
  return limits;
}

/** The use of one limit over time. */
export function AccountHistory({
  limits,
  decides,
  now,
}: {
  limits: ReturnType<typeof useLimits>;
  /** The limit that stops the account first, which is the first one to look at. */
  decides: string | null;
  now: number;
}) {
  const { t } = useTranslation();
  const nameOf = useLimitName();
  const [chosen, setChosen] = useState<string>();
  const [history, setHistory] = useState<HistoryView | "failed">();
  const known = typeof limits === "object" ? limits : [];
  const limit =
    known.find(({ window }) => window === chosen) ??
    known.find(({ window }) => window === decides) ??
    known[0];
  const { account, window } = limit ?? {};
  useEffect(() => {
    if (account === undefined || window === undefined) return;
    let current = true;
    limitHistory(account, window).then(
      (value) => {
        if (current) setHistory(value);
      },
      () => {
        if (current) setHistory("failed");
      },
    );
    return () => {
      current = false;
    };
    // `limits` is new after each value, and then the history is too.
  }, [account, window, limits]);
  if (limits === undefined) return null;
  if (limits === "failed" || history === "failed") return <FormError text={t("error.history")} />;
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
      {history !== undefined && <Use limit={limit} history={history} now={now} />}
    </>
  );
}

function Use({ limit, history, now }: { limit: LimitView; history: HistoryView; now: number }) {
  const { t, i18n } = useTranslation();
  const outlookOf = useOutlook(now);
  const [step, setStep] = useState<Step>("day");
  const percent = (value: number) => t("insights.percent", { percent: Math.round(value) });
  const date = new Intl.DateTimeFormat(i18n.language, {
    timeZone: "UTC",
    ...(step === "month"
      ? ({ month: "short", year: "2-digit" } as const)
      : ({ day: "numeric", month: "short" } as const)),
  });
  const use = withoutEmptyStart(bucketsOf(history.days, step, now)).map(
    ({ start, used, exhausted }): Column => ({
      key: start,
      label: isToday(start, step, now) ? nearDay(0, i18n.language) : date.format(start),
      value: used,
      text: [
        used === null ? t("insights.noData") : percent(used),
        ...(exhausted > 0 ? [t("insights.times", { count: exhausted })] : []),
      ].join(", "),
    }),
  );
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
  const outlook = outlookOf(limit.projection);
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
              limit.exhausted === 0
                ? t("insights.never")
                : t("insights.timesOnly", { count: limit.exhausted })
            }
            note={t("insights.lastMonth")}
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
            onChange={setStep}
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
