import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { type Column, Columns } from "../components/Columns";
import { Button, Choice, FormError, Section, Segments } from "../components/ui";
import { ProviderLogo } from "../components/ProviderLogo";
import { AccountName, useLimitName, useProviderName, useWindowName } from "../components/quota";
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
  isToday,
  nextRenewal,
  spendingOf,
  planUse,
  withoutEmptyStart,
} from "../insights";
import { exportHistory, limitHistory, listLimits, listPlans } from "../ipc";
import { useCommand } from "../overview";
import { DAY, daysUntil, formatDuration, formatMoment, nearDay } from "../time";
import { NoAccounts } from "./OverviewPage";

const STEPS = ["day", "week", "month"] as const satisfies Step[];

interface Props {
  overview: Overview;
  now: number;
  /** The account whose history the user asked for. */
  start: string | undefined;
  onAdd: () => void;
}

/** What the recorded values say: use, resets to come and what the plans cost. */
export function InsightsPage({ overview, now, start, onAdd }: Props) {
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
      <Section wide title={t("insights.limits")}>
        {limits.length === 0 ? (
          <p className="text-muted">{t("insights.noHistory")}</p>
        ) : (
          <Limits limits={limits} accounts={accounts} now={now} />
        )}
      </Section>
      {limits.length > 0 && (
        <Section wide title={t("insights.history")}>
          <History limits={limits} accounts={accounts} now={now} start={start} />
        </Section>
      )}
      <Section wide title={t("insights.calendar")}>
        <Calendar accounts={accounts} plans={plans} now={now} />
      </Section>
      <Section wide title={t("insights.plans")}>
        <Plans accounts={accounts} plans={plans} limits={limits} now={now} />
      </Section>
      <Section wide title={t("insights.export")}>
        <Export />
      </Section>
    </>
  );
}

function useLabels(accounts: AccountView[]) {
  const windowOf = useWindowName();
  const find = (id: string) => accounts.find((a) => a.id === id);
  const limitOf = ({ name, group }: Pick<LimitView, "name" | "group">) =>
    group === null ? windowOf(name) : `${group}, ${windowOf(name)}`;
  const nameOf = (id: string) => {
    const account = find(id);
    return account && <AccountName account={account} />;
  };
  return { nameOf, limitOf };
}

const TH = "pb-2 pr-4 text-xs font-normal";
const TD = "border-t border-line py-2.5 pr-4 align-top";
const TABLE = "w-full min-w-150 table-fixed text-left";

/** The tables of this page share their columns, so that they line up from one to the next. */
function Head({ titles }: { titles: [string, string, string, string, string] }) {
  const widths = ["w-[26%]", "w-[18%]", "w-[18%]", "w-[14%]", "w-[24%]"];
  return (
    <thead className="text-muted">
      <tr>
        {titles.map((title, index) => (
          <th key={title} scope="col" className={`${TH} ${widths[index] ?? ""}`}>
            {title}
          </th>
        ))}
      </tr>
    </thead>
  );
}

const OUTLOOK = { unknown: "text-muted", lasts: "", runs_out: "text-warn" };

/** The limits of each account that has some, in the order of the accounts. */
function byAccount(accounts: AccountView[], limits: LimitView[]) {
  return accounts.flatMap((account) => {
    const own = limits.filter((limit) => limit.account === account.id);
    return own.length === 0 ? [] : [{ account, own }];
  });
}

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
        <table className={TABLE}>
          <Head
            titles={[
              t("accounts.name"),
              t("insights.limit"),
              t("insights.peak"),
              t("insights.exhausted"),
              t("insights.outlook"),
            ]}
          />
          {byAccount(accounts, limits).map(({ account, own }) => (
            <tbody key={account.id}>
              {own.map((limit, index) => (
                <tr key={limit.window}>
                  {index === 0 && (
                    <th scope="rowgroup" rowSpan={own.length} className={`${TD} font-semibold`}>
                      {nameOf(account.id)}
                    </th>
                  )}
                  <th scope="row" className={`${TD} font-normal`}>
                    {limitOf(limit)}
                  </th>
                  <td className={TD}>
                    {limit.peak === null
                      ? t("quota.unknown")
                      : t("insights.percent", { percent: Math.round(limit.peak) })}
                  </td>
                  <td className={`${TD} ${limit.exhausted === 0 ? "text-muted" : ""}`}>
                    {limit.exhausted === 0
                      ? t("insights.never")
                      : t("insights.timesOnly", { count: limit.exhausted })}
                  </td>
                  <td className={`${TD} ${OUTLOOK[limit.projection.kind]}`}>{outlook(limit)}</td>
                </tr>
              ))}
            </tbody>
          ))}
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
  start,
}: {
  limits: LimitView[];
  accounts: AccountView[];
  now: number;
  start: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { limitOf } = useLabels(accounts);
  const providerOf = useProviderName();
  const [chosen, setChosen] = useState({ account: start ?? "", window: "" });
  const [step, setStep] = useState<Step>("day");
  const [history, setHistory] = useState<HistoryView>();
  const found = byAccount(accounts, limits);
  const current = found.find((f) => f.account.id === chosen.account) ?? found[0];
  const limit = current?.own.find((l) => l.window === chosen.window) ?? current?.own[0];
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
  const filters = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (start !== undefined) filters.current?.scrollIntoView({ block: "center" });
  }, [start]);
  if (current === undefined || limit === undefined) return null;

  const percent = (value: number) => t("insights.percent", { percent: Math.round(value) });
  const date = new Intl.DateTimeFormat(i18n.language, {
    timeZone: "UTC",
    ...(step === "month"
      ? ({ month: "short", year: "2-digit" } as const)
      : ({ day: "numeric", month: "short" } as const)),
  });
  const use = withoutEmptyStart(bucketsOf(history?.days ?? [], step, now)).map(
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
  const hours = history?.hours ?? [];
  const total = hours.reduce((sum, value) => sum + value, 0);
  const shares = hours.map((value) => (total > 0 ? (value / total) * 100 : 0));
  const top = Math.max(0, ...shares);
  // A round number above the highest column, so that the axis can be read.
  const ceiling = Math.max(10, Math.ceil(top / 10) * 10);
  const highest = use.reduce<Column | undefined>(
    (best, column) => (column.value !== null && column.value >= (best?.value ?? 0) ? column : best),
    undefined,
  );
  const hourOf = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
  const every = Math.ceil(use.length / 6);
  const providers = [...new Set(found.map((f) => f.account.provider))];
  const option = ({ id, alias }: AccountView): [string, string] => [id, alias];
  return (
    <>
      <div ref={filters} className="flex flex-wrap gap-x-8 gap-y-3">
        <Choice
          label={t("accounts.name")}
          icon={<ProviderLogo provider={current.account.provider} size="small" />}
          value={current.account.id}
          options={found.map((f) => option(f.account))}
          groups={providers.map((provider) => [
            providerOf(provider),
            found.filter((f) => f.account.provider === provider).map((f) => option(f.account)),
          ])}
          onChange={(id) => {
            setChosen({ account: id, window });
          }}
        />
        <Segments
          label={t("insights.limit")}
          value={window}
          options={current.own.map((l) => [l.window, limitOf(l)])}
          onChange={(id) => {
            setChosen({ account, window: id });
          }}
        />
      </div>
      {history !== undefined && (
        <>
          <div className="mt-2 grid gap-x-12 gap-y-8 min-[1100px]:grid-cols-2">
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
            {total > 0 ? (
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
            ) : (
              <div>
                <p className="flex min-h-7.5 items-center font-semibold">
                  {t("insights.hoursTitle")}
                </p>
                <p className="mt-1 text-muted">{t("insights.noHours")}</p>
              </div>
            )}
          </div>
          <p className="text-xs text-muted">{t("insights.useHelp")}</p>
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
  const { nameOf } = useLabels(accounts);
  const limitOf = useLimitName();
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
          className="grid gap-y-1 border-t border-line pt-3 sm:grid-cols-[26%_minmax(0,1fr)]"
        >
          <dt className="font-semibold first-letter:uppercase">
            {daysUntil(start, now) <= 1
              ? nearDay(daysUntil(start, now), i18n.language)
              : day.format(start)}
          </dt>
          <dd className="min-w-0">
            <ul className="flex flex-col gap-1.5">
              {events.map(({ at, account, quota }) => (
                <li
                  key={`${account.id} ${quota?.id ?? ""}`}
                  className="grid grid-cols-[24.3%_minmax(0,1fr)_32.4%] items-center"
                >
                  <span className="text-muted">
                    {quota !== null &&
                      [
                        quota.reset?.approximate === true
                          ? t("insights.about", { time: time.format(at) })
                          : time.format(at),
                        at - now < DAY &&
                          t("insights.soon", { duration: formatDuration(at - now, i18n.language) }),
                      ]
                        .filter(Boolean)
                        .join(", ")}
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
        <table className={TABLE}>
          <Head
            titles={[
              t("accounts.name"),
              t("plan.title"),
              t("plan.price"),
              t("insights.renews"),
              t("insights.level"),
            ]}
          />
          <tbody>
            {rows.map(({ id, plan, renewal, level }) => (
              <tr key={id}>
                <th scope="row" className={`${TD} font-semibold`}>
                  {nameOf(id)}
                </th>
                <td className={TD}>
                  {[plan.plan, plan.kind === "paid" ? null : t(`plan.kinds.${plan.kind}`)]
                    .filter(Boolean)
                    .join(", ")}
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
                    : `${t("insights.percent", { percent: Math.round(level.peak ?? 0) })}, ${limitOf(level)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="font-display text-base font-semibold">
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
