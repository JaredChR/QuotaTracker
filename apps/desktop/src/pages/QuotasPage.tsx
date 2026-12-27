import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AccountList } from "../components/AccountList";
import { FilterBar } from "../components/FilterBar";
import { Button, EmptyState, NOTICE } from "../components/ui";
import type { Overview } from "../generated/Overview";
import { type Filters, matches } from "../model";

interface Props {
  overview: Overview;
  now: number;
  /** The account that is open next to the list. */
  selected: string | undefined;
  filters: Filters;
  /** The accounts that are syncing now. */
  syncing: ReadonlySet<string>;
  onFilter: (filters: Filters) => void;
  onOpen: (id: string) => void;
  onAdd: () => void;
}

/** What is left in every account and when it comes back, without a click. */
export function QuotasPage({
  overview,
  now,
  selected,
  filters,
  syncing,
  onFilter,
  onOpen,
  onAdd,
}: Props) {
  const { accounts } = overview;
  const { t } = useTranslation();
  if (accounts.length === 0)
    return (
      <EmptyState
        title={t("empty.title")}
        body={t("empty.body")}
        action={
          <Button look="primary" onClick={onAdd}>
            {t("nav.add")}
          </Button>
        }
      />
    );
  const synced = accounts.filter(({ manual }) => !manual);
  const offline = synced.length > 0 && synced.every(({ error }) => error === "offline");
  const shown = accounts.filter((account) => matches(account, filters));
  return (
    <>
      {offline && (
        <p role="status" className={NOTICE}>
          <WifiOff aria-hidden="true" size={16} className="text-warn" />
          <strong className="font-semibold">{t("offline.title")}</strong>
          <span>{t("offline.body")}</span>
        </p>
      )}
      {accounts.length > 1 && (
        <FilterBar accounts={accounts} filters={filters} shown={shown.length} onChange={onFilter} />
      )}
      {shown.length === 0 ? (
        <p className="border-t border-line py-12 text-center text-muted">{t("filter.nothing")}</p>
      ) : (
        <AccountList
          accounts={shown}
          now={now}
          selected={selected}
          limit={filters.limit}
          syncing={syncing}
          onOpen={onOpen}
        />
      )}
    </>
  );
}
