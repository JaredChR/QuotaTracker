import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import { ALL, type Filters, NO_FILTERS, byProvider, kindOf, providerName } from "../model";
import { useWindowName } from "./quota";
import { Button, INPUT } from "./ui";

const STATUSES = ["available", "low", "exhausted", "unknown"] as const;

interface Props {
  accounts: AccountView[];
  filters: Filters;
  /** How many accounts are in sight. */
  shown: number;
  onChange: (filters: Filters) => void;
}

/** Which accounts to see. A limit also decides what each row shows. */
export function FilterBar({ accounts, filters, shown, onChange }: Props) {
  const { t } = useTranslation();
  const nameOf = useWindowName();
  const limits = new Map(
    accounts
      .flatMap(({ windows }) => windows)
      .sort((a, b) => length(a) - length(b))
      .flatMap((quota) => {
        const kind = kindOf(quota);
        return kind === undefined ? [] : [[kind, nameOf(quota.name)] as const];
      }),
  );
  const providers = new Map(
    byProvider(accounts).map(({ provider }) => {
      const name = providerName(provider) ?? "";
      return [name, name === "" ? t("provider.other") : name] as const;
    }),
  );
  const statuses = STATUSES.map((status) => [status, t(`filter.${status}`)] as const);
  const active = Object.values(filters).some((value) => value !== ALL);
  const filter = (name: keyof Filters, options: (readonly [string, string])[]) => (
    <select
      aria-label={t(`filter.${name}`)}
      className={`${INPUT} cursor-pointer ${filters[name] === ALL ? "border-line! text-muted" : "bg-raised! font-medium"}`}
      value={filters[name]}
      onChange={(event) => {
        onChange({ ...filters, [name]: event.target.value });
      }}
    >
      <option value={ALL}>{t(`filter.any.${name}`)}</option>
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
  );
  return (
    <div role="group" aria-label={t("filter.title")} className="flex flex-wrap items-center gap-2">
      {filter("limit", [...limits])}
      {filter("provider", [...providers])}
      {filter("status", statuses)}
      <span role="status" className="ml-1 text-xs text-muted empty:hidden">
        {active && t("filter.shown", { shown, total: accounts.length })}
      </span>
      {active && (
        <Button
          look="plain"
          className="ml-auto"
          onClick={() => {
            onChange(NO_FILTERS);
          }}
        >
          {t("filter.clear")}
        </Button>
      )}
    </div>
  );
}

/** In minutes, to list the shortest limit first. */
function length({ name }: AccountView["windows"][number]): number {
  if (name.kind === "rolling") return name.minutes;
  return { weekly: 10_080, monthly: 43_200, other: 100_000 }[name.kind];
}
