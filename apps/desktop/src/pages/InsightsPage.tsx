import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { type Column, Columns } from "../components/Columns";
import { Button, Choice, FormError, Section } from "../components/ui";
import { AccountName, useProviderName, useWindowName } from "../components/quota";
import type { AccountView } from "../generated/AccountView";
import type { HistoryView } from "../generated/HistoryView";
import type { LimitView } from "../generated/LimitView";
import type { Overview } from "../generated/Overview";
import type { SubscriptionView } from "../generated/SubscriptionView";
import {
  type Step,
  bucketsOf,
  calendar,
  formatMoney,
  nextRenewal,
  spendingOf,
  planUse,
} from "../insights";
import { exportHistory, limitHistory, listLimits, listPlans } from "../ipc";
import { useCommand } from "../overview";
import { formatMoment } from "../time";
import { NoAccounts } from "./OverviewPage";

const STEPS = ["day", "week", "month"] as const satisfies Step[];

interface Props {
  overview: Overview;
  now: number;
  onAdd: () => void;
}

/** What the recorded values say: use, resets to come and what the plans cost. */
export function InsightsPage({ overview, now, onAdd }: Props) {
  const { t } = useTranslation();
  const [limits, setLimits] = useState<LimitView[]>();
  const [plans, setPlans] = useState<Map<string, SubscriptionView>>(new Map());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    Promise.all([listLimits(), listPlans()]).then(
      ([found, all]) => {
        if (!current) return;
        setFailed(false);
        setLimits(found);
        setPlans(
          new Map(
            all.flatMap(({ account, subscription }) =>
              subscription === null ? [] : [[account, subscription]],
            ),
          ),
        );
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [overview]);

  const { accounts } = overview;
  if (accounts.length === 0) return <NoAccounts onAdd={onAdd} />;
  if (failed) return <FormError text={t("error.storage")} />;
  if (limits === undefined) return <p role="status">{t("load.loading")}</p>;
  return (
    <>
      <Section title={t("insights.limits")}>
        {limits.length === 0 ? (
          <p className="text-muted">{t("insights.noHistory")}</p>
        ) : (
          <Limits limits={limits} accounts={accounts} now={now} />
        )}
      </Section>
      {limits.length > 0 && (
        <Section title={t("insights.history")}>
          <History limits={limits} accounts={accounts} now={now} />
        </Section>
      )}
      <Section title={t("insights.calendar")}>
        <Calendar accounts={accounts} plans={plans} now={now} />
      </Section>
      <Section title={t("insights.plans")}>
        <Plans accounts={accounts} plans={plans} limits={limits} now={now} />
      </Section>
      <Section title={t("insights.export")}>
        <Export />
      </Section>
    </>
  );
}

function useLabels(accounts: AccountView[]) {
  const providerOf = useProviderName();
  const windowOf = useWindowName();
  const find = (id: string) => accounts.find((a) => a.id === id);
  const accountOf = (id: string) => {
    const account = find(id);
    return account === undefined ? "" : `${providerOf(account.provider)} · ${account.alias}`;
  };
  const limitOf = ({ name, group }: Pick<LimitView, "name" | "group">) =>
    group === null ? windowOf(name) : `${group} · ${windowOf(name)}`;
  const nameOf = (id: string) => {
    const account = find(id);
    return account && <AccountName account={account} />;
  };
  return { accountOf, nameOf, limitOf };
}

const TH = "pb-2 pr-4 text-[13px] font-normal";
const TD = "border-t border-line py-2.5 pr-4";

function Limits({
  limits,
  accounts,
  now,
}: {
  limits: LimitView[];
  accounts: AccountView[];
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const { nameOf, limitOf } = useLabels(accounts);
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
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-muted">
            <tr>
              <th className={TH}>{t("insights.limit")}</th>
              <th className={TH}>{t("insights.peak")}</th>
              <th className={TH}>{t("insights.exhausted")}</th>
              <th className={TH}>{t("insights.outlook")}</th>
            </tr>
          </thead>
          <tbody>
            {limits.map((limit) => (
              <tr key={`${limit.account} ${limit.window}`}>
                <th scope="row" className={`${TD} max-w-60`}>
                  <span className="font-semibold">{nameOf(limit.account)}</span>
                  <span className="ml-8.5 text-[13px] font-normal text-muted">
                    {limitOf(limit)}
                  </span>
                </th>
                <td className={TD}>
                  {limit.peak === null
                    ? t("quota.unknown")
                    : t("insights.percent", { percent: Math.round(limit.peak) })}
                </td>
                <td className={TD}>{limit.exhausted}</td>
                <td className={TD}>{outlook(limit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="max-w-prose text-muted">{t("insights.outlookHelp")}</p>
    </>
  );
}

function History({
  limits,
  accounts,
  now,
}: {
  limits: LimitView[];
  accounts: AccountView[];
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const { accountOf, limitOf } = useLabels(accounts);
  const keyOf = ({ account, window }: LimitView) => `${account} ${window}`;
  const [chosen, setChosen] = useState("");
  const [step, setStep] = useState<Step>("day");
  const [history, setHistory] = useState<HistoryView>();
  const limit = limits.find((l) => keyOf(l) === chosen) ?? limits[0];
  const { account, window } = limit ?? { account: "", window: "" };
  useEffect(() => {
    let current = true;
    limitHistory(account, window).then(
      (value) => {
        if (current) setHistory(value);
      },
      () => {
        if (current) setHistory(undefined);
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
  const use = bucketsOf(history?.days ?? [], step, now).map(
    ({ start, used, exhausted }): Column => ({
      key: start,
      label: date.format(start),
      value: used,
      text: [
        used === null ? t("insights.noData") : percent(used),
        ...(exhausted > 0 ? [t("insights.times", { count: exhausted })] : []),
      ].join(", "),
    }),
  );
  const hours = history?.hours ?? [];
  const total = hours.reduce((sum, value) => sum + value, 0);
  const shares = hours.map((value) => (total > 0 ? (value / total) * 100 : 0));
  const top = Math.max(0, ...shares);
  return (
    <>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label={t("insights.limit")}
          value={keyOf(limit)}
          options={limits.map((l) => [keyOf(l), `${accountOf(l.account)} · ${limitOf(l)}`])}
          onChange={setChosen}
        />
        <Choice
          label={t("insights.step")}
          value={step}
          options={STEPS.map((s) => [s, t(`insights.steps.${s}`)])}
          onChange={setStep}
        />
      </div>
      {history !== undefined && (
        <>
          <Columns
            title={t("insights.useTitle")}
            heading={t(`insights.steps.${step}`)}
            columns={use}
            main={use.at(-1)?.key}
            max={100}
            scale={[percent(100), percent(0)]}
          />
          <p className="text-muted">{t("insights.useHelp")}</p>
          {total > 0 ? (
            <Columns
              title={t("insights.hoursTitle")}
              heading={t("insights.hour")}
              columns={shares.map((value, hour) => ({
                key: hour,
                label: `${String(hour).padStart(2, "0")}:00`,
                value,
                text: percent(value),
              }))}
              main={shares.indexOf(top)}
              max={top}
              scale={[percent(top), percent(0)]}
            />
          ) : (
            <p className="text-muted">{t("insights.noHours")}</p>
          )}
        </>
      )}
    </>
  );
}

function Calendar({
  accounts,
  plans,
  now,
}: {
  accounts: AccountView[];
  plans: Map<string, SubscriptionView>;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const { nameOf, limitOf } = useLabels(accounts);
  const days = calendar(accounts, plans, now);
  if (days.length === 0) return <p className="text-muted">{t("insights.noEvents")}</p>;
  const day = new Intl.DateTimeFormat(i18n.language, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const time = new Intl.DateTimeFormat(i18n.language, { hour: "numeric", minute: "2-digit" });
  return (
    <dl className="flex flex-col gap-3">
      {days.map(([start, events]) => (
        <div
          key={start}
          className="flex flex-wrap gap-x-4 gap-y-1 border-line not-first:border-t not-first:pt-3"
        >
          <dt className="w-28 font-semibold">{day.format(start)}</dt>
          <dd className="min-w-0 flex-1">
            <ul className="flex flex-col gap-1.5">
              {events.map(({ at, account, quota }) => (
                <li
                  key={`${account.id} ${quota?.id ?? ""}`}
                  className="flex flex-wrap items-center gap-x-3"
                >
                  <span className="w-24 text-muted">
                    {quota === null
                      ? t("insights.allDay")
                      : quota.reset?.approximate === true
                        ? t("insights.about", { time: time.format(at) })
                        : time.format(at)}
                  </span>
                  {nameOf(account.id)}
                  <span className="text-muted">
                    {quota === null ? t("insights.renewal") : limitOf(quota)}
                  </span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Plans({
  accounts,
  plans,
  limits,
  now,
}: {
  accounts: AccountView[];
  plans: Map<string, SubscriptionView>;
  limits: LimitView[];
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const { nameOf, limitOf } = useLabels(accounts);
  if (plans.size === 0) return <p className="max-w-prose text-muted">{t("insights.noPlans")}</p>;
  const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short" });
  const rows = accounts.flatMap(({ id }) => {
    const plan = plans.get(id);
    if (plan === undefined) return [];
    const renewal = nextRenewal(plan, now);
    const level = planUse(limits.filter(({ account }) => account === id));
    return [{ id, plan, renewal, level }];
  });
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-muted">
            <tr>
              <th className={TH}>{t("accounts.name")}</th>
              <th className={TH}>{t("plan.title")}</th>
              <th className={TH}>{t("plan.price")}</th>
              <th className={TH}>{t("insights.renews")}</th>
              <th className={TH}>{t("insights.level")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, plan, renewal, level }) => (
              <tr key={id}>
                <th scope="row" className={`${TD} max-w-60 font-semibold`}>
                  {nameOf(id)}
                </th>
                <td className={TD}>
                  {[plan.plan, plan.kind === "paid" ? null : t(`plan.kinds.${plan.kind}`)]
                    .filter(Boolean)
                    .join(" · ")}
                </td>
                <td className={TD}>
                  {plan.priceMinor !== null &&
                    plan.currency !== null &&
                    t(`insights.per.${plan.billing}`, {
                      price: formatMoney(plan.priceMinor, plan.currency, i18n.language),
                    })}
                </td>
                <td className={TD}>{renewal !== null && date.format(renewal)}</td>
                <td className={TD}>
                  {level === undefined
                    ? t("quota.unknown")
                    : `${t("insights.percent", { percent: Math.round(level.peak ?? 0) })} · ${limitOf(level)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="font-semibold">
        {spendingOf([...plans.values()]).map(({ currency, monthly, yearly }) => (
          <li key={currency}>
            {t("insights.total", {
              monthly: formatMoney(monthly, currency, i18n.language),
              yearly: formatMoney(yearly, currency, i18n.language),
            })}
          </li>
        ))}
      </ul>
      <p className="max-w-prose text-muted">{t("insights.levelHelp")}</p>
    </>
  );
}

function Export() {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [path, setPath] = useState<string>();
  return (
    <>
      <p className="max-w-prose text-muted">{t("insights.exportHelp")}</p>
      <div className="flex flex-wrap gap-2">
        {(["csv", "json"] as const).map((format) => (
          <Button
            key={format}
            disabled={busy}
            onClick={() => {
              setPath(undefined);
              run(() => exportHistory(format), setPath);
            }}
          >
            {t(`insights.formats.${format}`)}
          </Button>
        ))}
      </div>
      <FormError text={error} />
      <p role="status" className="break-all">
        {path !== undefined && t("insights.exported", { path })}
      </p>
    </>
  );
}
