import { ChevronRight, Pause } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import { byProvider, decidingWindow, statusOf } from "../model";
import { ProviderLogo } from "./ProviderLogo";
import {
  FreshnessBadge,
  QuotaBar,
  QuotaText,
  ResetCell,
  SourceBadge,
  SyncProblemText,
  useProviderName,
  useWindowName,
} from "./quota";
import { WHOLE_ROW } from "./ui";

interface Props {
  accounts: AccountView[];
  now: number;
  /** The account that is open next to the list. */
  selected?: string | undefined;
  onOpen: (id: string) => void;
}

/** The list measures itself, not the window, because an open account takes part of the width. */
const GRID =
  "grid grid-cols-2 gap-x-5 px-5 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9.5rem_1rem] @2xl:gap-x-8";

/** One row for each account, with the limit that stops it first. The other limits are one click away. */
export function AccountList({ accounts, now, selected, onOpen }: Props) {
  const { t } = useTranslation();
  return (
    <div className="@container -mx-5">
      {/* Each row says the same in words, so screen readers do not need the headings. */}
      <div
        aria-hidden="true"
        className={`${GRID} border-b border-line pb-2 text-xs text-muted @max-2xl:hidden`}
      >
        <span>{t("accounts.name")}</span>
        <span>{t("list.available")}</span>
        <span>{t("list.resets")}</span>
      </div>
      <ul className="@max-2xl:border-t @max-2xl:border-line">
        {byProvider(accounts).map((account) => (
          <Row
            key={account.id}
            account={account}
            now={now}
            selected={account.id === selected}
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
  onOpen,
}: {
  account: AccountView;
  now: number;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const providerOf = useProviderName();
  const nameOf = useWindowName();
  const { summary, freshness } = account;
  const quota = decidingWindow(account);
  const limit =
    quota &&
    [quota.group, nameOf(quota.name)].filter((part) => part !== null && part !== "").join(", ");
  return (
    <li
      className={`relative ${GRID} items-center border-b border-line py-3.5 focus-within:bg-card hover:bg-card ${selected ? "bg-card" : ""}`}
    >
      <div className="row-span-2 flex min-w-0 items-start gap-3 self-start @2xl:row-span-1 @2xl:self-center">
        <span className="mt-0.5">
          <ProviderLogo provider={account.provider} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <button
            type="button"
            title={t(`status.${statusOf(summary.left)}`)}
            aria-current={selected ? "true" : undefined}
            className={`line-clamp-2 text-left text-name leading-snug font-semibold break-words ${WHOLE_ROW}`}
            onClick={() => {
              onOpen(account.id);
            }}
          >
            {account.alias}
          </button>
          <span className="text-xs text-muted">{providerOf(account.provider)}</span>
          {/* Only what is out of the ordinary. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted empty:hidden">
            <SyncProblemText account={account} />
            {freshness !== "fresh" && (
              <span className="inline-block first-letter:uppercase">
                <FreshnessBadge freshness={freshness} observedAt={account.observedAt} now={now} />
              </span>
            )}
            {account.source !== "official" && <SourceBadge source={account.source} />}
            {account.paused && (
              <span className="flex items-center gap-1.5">
                <Pause aria-hidden="true" size={14} />
                {t("account.paused")}
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <QuotaText left={summary.left} size="large" />
          {limit !== undefined && (
            <span className="text-xs text-muted">
              {summary.incomplete ? t("overview.incomplete", { name: limit }) : limit}
            </span>
          )}
        </div>
        <QuotaBar left={summary.left} />
      </div>
      <div className="col-start-2 mt-1 text-xs @2xl:col-start-3 @2xl:mt-0 @2xl:text-sm">
        {quota !== undefined && <ResetCell quota={quota} now={now} />}
      </div>
      <ChevronRight
        aria-hidden="true"
        size={16}
        className="text-muted @max-2xl:hidden @2xl:col-start-4"
      />
    </li>
  );
}
