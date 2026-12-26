import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { HistoryView } from "../generated/HistoryView";
import type { LimitView } from "../generated/LimitView";
import { type Step, bucketsOf, isToday, withoutEmptyStart } from "../insights";
import { limitHistory, listLimits } from "../ipc";
import { formatMoment, nearDay } from "../time";
import { type Column, Columns } from "./Columns";
import { useLimitName } from "./quota";
import { Choice, Fold, FormError, Part, Segments } from "./ui";

const STEPS = ["day", "week", "month"] as const satisfies Step[];

/** What the recorded values of one account say. It never shows the values of another one. */
export function AccountHistory({ account, now }: { account: AccountView; now: number }) {
  const { t } = useTranslation();
  const { id } = account;
  const [limits, setLimits] = useState<LimitView[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    listLimits().then(
      (all) => {
        if (!current) return;
        setFailed(false);
        setLimits(all.filter((limit) => limit.account === id));
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
    // The account is a new object after each change, and then its history can be new too.
  }, [account, id]);
  if (limits === undefined || failed)
    return failed ? (
      <Part title={t("insights.history")}>
        <FormError text={t("error.history")} />
      </Part>
    ) : null;
  if (limits.length === 0)
    return (
      <Part title={t("insights.history")}>
        <p className="text-muted">{t("insights.noHistory")}</p>
      </Part>
    );
  return (
    <>
      <Use limits={limits} decides={account.summary.window} now={now} />
      <Fold title={t("insights.estimate")}>
        <Estimate limits={limits} now={now} />
      </Fold>
    </>
  );
}

function Use({
  limits,
  decides,
  now,
}: {
  limits: LimitView[];
  /** The limit that stops the account first, which is the first one to look at. */
  decides: string | null;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const nameOf = useLimitName();
  const [chosen, setChosen] = useState<string>();
  const [step, setStep] = useState<Step>("day");
  const [history, setHistory] = useState<HistoryView | "failed">();
  const limit =
    limits.find(({ window }) => window === chosen) ??
    limits.find(({ window }) => window === decides) ??
    limits[0];
  const { account, window } = limit ?? { account: "", window: "" };
  useEffect(() => {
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
    // `limits` is new after each change, and then the history can be too.
  }, [account, window, limits]);
  if (limit === undefined) return null;

  const percent = (value: number) => t("insights.percent", { percent: Math.round(value) });
  const date = new Intl.DateTimeFormat(i18n.language, {
    timeZone: "UTC",
    ...(step === "month"
      ? ({ month: "short", year: "2-digit" } as const)
      : ({ day: "numeric", month: "short" } as const)),
  });
  const known = history === "failed" ? undefined : history;
  const use = withoutEmptyStart(bucketsOf(known?.days ?? [], step, now)).map(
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
  return (
    <>
      <Part title={t("insights.history")}>
        {limits.length > 1 && (
          <Choice
            label={t("insights.limit")}
            value={limit.window}
            options={limits.map((l) => [l.window, nameOf(l)])}
            onChange={setChosen}
          />
        )}
        {history === "failed" && <FormError text={t("error.history")} />}
        {known !== undefined && (
          <>
            <Columns
              title={t("insights.useTitle")}
              headline={highest === undefined ? t("quota.unknown") : percent(highest.value ?? 0)}
              note={
                highest === undefined ? "" : t(`insights.useNote.${step}`, { date: highest.label })
              }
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
            <p className="flex justify-between gap-3">
              <span className="text-muted">{t("insights.exhausted")}</span>
              {limit.exhausted === 0
                ? t("insights.never")
                : t("insights.timesOnly", { count: limit.exhausted })}
            </p>
          </>
        )}
      </Part>
      {known !== undefined && (
        <Fold title={t("insights.hoursTitle")}>
          <Hours hours={known.hours} />
        </Fold>
      )}
    </>
  );
}

function Hours({ hours }: { hours: number[] }) {
  const { t } = useTranslation();
  const total = hours.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return <p className="text-muted">{t("insights.noHours")}</p>;
  const percent = (value: number) => t("insights.percent", { percent: Math.round(value) });
  const hourOf = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
  const shares = hours.map((value) => (value / total) * 100);
  const top = Math.max(0, ...shares);
  // A round number above the highest column, so that the axis can be read.
  const ceiling = Math.max(10, Math.ceil(top / 10) * 10);
  return (
    <>
      <Columns
        title={t("insights.hoursTitle")}
        headline={hourOf(shares.indexOf(top))}
        note={t("insights.hoursNote", { percent: percent(top) })}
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
      <p className="text-xs text-muted">{t("insights.hoursHelp")}</p>
    </>
  );
}

const OUTLOOK = { unknown: "text-muted", lasts: "", runs_out: "text-warn" };

/** Whether each limit lasts until its reset, if the use of now goes on. */
function Estimate({ limits, now }: { limits: LimitView[]; now: number }) {
  const { t, i18n } = useTranslation();
  const nameOf = useLimitName();
  const outlook = ({ projection }: LimitView) => {
    if (projection.kind !== "runs_out") return t(`insights.projection.${projection.kind}`);
    const from = formatMoment(projection.from, now, i18n.language);
    return projection.to === null
      ? t("insights.projection.maybe", { from })
      : t("insights.projection.runsOut", {
          from,
          to: formatMoment(projection.to, now, i18n.language),
        });
  };
  return (
    <>
      <dl className="flex flex-col gap-3">
        {limits.map((limit) => (
          <div key={limit.window}>
            <dt className="text-xs text-muted">{nameOf(limit)}</dt>
            <dd className={OUTLOOK[limit.projection.kind]}>{outlook(limit)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">{t("insights.outlookHelp")}</p>
    </>
  );
}
