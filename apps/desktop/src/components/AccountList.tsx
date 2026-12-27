import { ChevronRight, RefreshCw } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import { ALL, byProvider, shownLimit, statusOf } from "../model";
import { ProviderLogo } from "./ProviderLogo";
import {
  DecidingLimit,
  QuotaBar,
  QuotaText,
  ResetCell,
  RowNotes,
  useProviderName,
  useResetHint,
} from "./quota";
import { WHOLE_ROW, moveInList, revealRow } from "./ui";

interface Props {
  accounts: AccountView[];
  now: number;
  /** The account that is open next to the list. */
  selected?: string | undefined;
  /** The kind of limit to show, instead of the one that stops each account first. */
  limit?: string;
  /** The accounts that are syncing now. */
  syncing?: ReadonlySet<string>;
  onOpen: (id: string) => void;
}

/** The list measures itself, not the window, because an open account takes part of the width. */
const GRID =
  "grid grid-cols-2 gap-x-5 px-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_10rem_1rem] @3xl:gap-x-7";
/** The name of the limit, and what is left of it. */
const LIMIT =
  "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 @3xl:grid-cols-[7.5rem_minmax(0,1fr)] @3xl:gap-x-5";

/** One row for each account, with the limit that stops it first. The other limits are one click away. */
export function AccountList({ accounts, now, selected, limit = ALL, syncing, onOpen }: Props) {
  const { t } = useTranslation();
  return (
    <div className="@container -mx-5">
      {/* Each row says the same in words, so screen readers do not need the headings. */}
      <div
        aria-hidden="true"
        className={`${GRID} border-b border-line pb-2 text-xs text-muted @max-3xl:hidden`}
      >
        <span>{t("accounts.name")}</span>
        <span className={LIMIT}>
          <span>{t("list.limit")}</span>
          <span>{t("list.available")}</span>
        </span>
        <span>{t("list.resets")}</span>
      </div>
      <ul className="@max-3xl:border-t @max-3xl:border-line">
        {byProvider(accounts).map((account) => (
          <Row
            key={account.id}
            account={account}
            now={now}
            selected={account.id === selected}
            limit={limit}
            syncing={syncing?.has(account.id) === true}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </div>
  );
}

function Row({
  account,
  now,
  selected,
  limit,
  syncing,
  onOpen,
}: {
  account: AccountView;
  now: number;
  selected: boolean;
  limit: string;
  syncing: boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const providerOf = useProviderName();
  const hintOf = useResetHint(now);
  const id = useId();
  const { quota, left, incomplete } = shownLimit(account, limit);
  return (
    <li
      className={`relative ${GRID} items-center border-b border-line py-3.5 focus-within:bg-card hover:bg-card ${selected ? "bg-card" : ""}`}
    >
      <div className="row-span-2 flex min-w-0 items-start gap-3 self-start @3xl:row-span-1 @3xl:self-center">
        <span className="mt-0.5">
          <ProviderLogo provider={account.provider} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <button
            type="button"
            title={hintOf(quota) ?? t(`status.${statusOf(left)}`)}
            data-account={account.id}
            aria-describedby={`${id}-provider ${id}-notes ${id}-limit ${id}-reset`}
            aria-current={selected ? "true" : undefined}
            className={`line-clamp-2 text-left text-name leading-snug font-semibold break-words ${WHOLE_ROW}`}
            onClick={() => {
              onOpen(account.id);
            }}
            onKeyDown={moveInList}
            onFocus={revealRow}
          >
            {account.alias}
          </button>
          <span id={`${id}-provider`} className="flex items-center gap-1.5 text-xs text-muted">
            {providerOf(account.provider)}
            {syncing && (
              <RefreshCw aria-hidden="true" size={12} className="motion-safe:animate-spin" />
            )}
          </span>
          <RowNotes id={`${id}-notes`} account={account} now={now} />
        </div>
      </div>
      <div id={`${id}-limit`} className={LIMIT}>
        <div className="min-w-0 self-center @3xl:row-span-2">
          <DecidingLimit quota={quota} incomplete={incomplete} />
        </div>
        <QuotaText left={left} large />
        <div className="col-span-2 @3xl:col-span-1 @3xl:col-start-2">
          <QuotaBar left={left} />
        </div>
      </div>
      <div
        id={`${id}-reset`}
        className="col-start-2 mt-1 text-xs @3xl:col-start-3 @3xl:mt-0 @3xl:text-sm"
      >
        {quota !== undefined && <ResetCell quota={quota} now={now} />}
      </div>
      <ChevronRight
        aria-hidden="true"
        size={16}
        className="text-muted @max-3xl:hidden @3xl:col-start-4"
      />
    </li>
  );
}
