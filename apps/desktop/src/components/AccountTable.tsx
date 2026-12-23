import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { QuotaView } from "../generated/QuotaView";
import { type Status, byReturn, connectionOf, limitColumns, statusOf } from "../model";
import { formatDuration } from "../time";
import { ProviderLogo } from "./ProviderLogo";
import {
  BackAt,
  FreshnessBadge,
  QuotaBar,
  QuotaText,
  ResetCountdown,
  SourceBadge,
  SyncProblemText,
  useProviderName,
  useWindowName,
} from "./quota";
import { Button } from "./ui";

const STATUSES = ["available", "low", "exhausted", "unknown"] as const satisfies Status[];

interface Props {
  accounts: AccountView[];
  now: number;
  onOpen: (id: string) => void;
  /** The first group: its header, and its account, which is then not repeated below. */
  best?: { header: ReactNode; id: string | undefined; empty: string | undefined };
}

/** Every account with one column for each kind of limit, so that the same limits can be compared. */
export function AccountTable({ accounts, now, onOpen, best }: Props) {
  const { t, i18n } = useTranslation();
  const columns = limitColumns(accounts);
  const chosen = accounts.find(({ id }) => id === best?.id);
  const span = columns.length + 2;
  const rows = (list: AccountView[]) =>
    list.map((account) => (
      <Row
        key={account.id}
        account={account}
        columns={columns.map(({ of }) => of(account))}
        now={now}
        onOpen={onOpen}
      />
    ));
  return (
    <table className="-mx-5 w-[calc(100%+40px)] table-fixed border-separate border-spacing-0 border-t border-line text-left">
      <thead className="text-xs text-muted *:*:sticky *:*:top-0 *:*:z-20 *:*:border-b *:*:border-line *:*:bg-bg *:*:py-2 *:*:align-bottom *:*:font-normal">
        <tr>
          <th className="w-[32%] pr-3 pl-5 sm:w-52">{t("accounts.name")}</th>
          {columns.map(({ kind, minutes }) => (
            <th key={kind} className="pr-3 sm:pr-5">
              {kind === "rolling" && minutes !== undefined
                ? t("table.hours", { duration: formatDuration(minutes * 60_000, i18n.language) })
                : t(`table.${kind}`)}
            </th>
          ))}
          {/* Narrow windows have no room for it, and show the age under the name. */}
          <th className="text-right max-sm:w-0 sm:w-36 sm:pr-5">
            <span className="max-sm:hidden">{t("table.age")}</span>
          </th>
        </tr>
      </thead>
      {best !== undefined && (
        <tbody>
          <tr>
            <th colSpan={span} className={GROUP}>
              {best.header}
            </th>
          </tr>
          {chosen !== undefined ? (
            rows([chosen])
          ) : (
            <tr>
              <td colSpan={span} className="h-13 border-b border-line px-5 text-muted">
                {best.empty}
              </td>
            </tr>
          )}
        </tbody>
      )}
      {STATUSES.map((status) => {
        const list = accounts.filter(
          (account) => account !== chosen && statusOf(account.summary.left) === status,
        );
        if (list.length === 0) return null;
        if (status === "exhausted") list.sort(byReturn);
        return (
          <tbody key={status}>
            <tr>
              <th scope="rowgroup" colSpan={span} className={GROUP}>
                <span className="flex items-center gap-2">
                  <StatusIcon status={status} />
                  {t(`table.status.${status}`)}
                  <span className="font-normal text-muted">{list.length}</span>
                </span>
              </th>
            </tr>
            {rows(list)}
          </tbody>
        );
      })}
    </table>
  );
}

const GROUP = "border-b border-line bg-side/60 px-5 py-2 font-semibold";
const CELL = "border-b border-line py-3 align-top";
const GAP = "pr-3 sm:pr-5";

const STATUS_COLOR: Record<Status, string> = {
  available: "text-ok",
  low: "text-warn",
  exhausted: "text-exhausted",
  unknown: "text-unknown",
};

/** A gauge that empties. The name of the group is next to it. */
function StatusIcon({ status }: { status: Status }) {
  return (
    <svg viewBox="0 0 14 14" aria-hidden="true" className={`size-3.5 ${STATUS_COLOR[status]}`}>
      <circle
        cx="7"
        cy="7"
        r="5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={status === "unknown" ? "2 2.3" : undefined}
      />
      {status === "available" && <circle cx="7" cy="7" r="3" fill="currentColor" />}
      {status === "low" && <path d="M7 7V4a3 3 0 0 1 3 3Z" fill="currentColor" />}
    </svg>
  );
}

function Row({
  account,
  columns,
  now,
  onOpen,
}: {
  account: AccountView;
  columns: QuotaView[][];
  now: number;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const providerOf = useProviderName();
  const connection = connectionOf(account.provider);
  const open = () => {
    onOpen(account.id);
  };
  // Nothing else in a used up account can be used, so only the limit that stops it stands out.
  const used = statusOf(account.summary.left) === "exhausted";
  const age = (
    <>
      <span className="inline-block first-letter:uppercase">
        <FreshnessBadge freshness={account.freshness} observedAt={account.observedAt} now={now} />
      </span>
      {account.source !== "official" && <SourceBadge source={account.source} />}
      {account.paused && <span>{t("account.paused")}</span>}
    </>
  );
  return (
    <tr className="relative focus-within:bg-card hover:bg-card">
      <th scope="row" className={`${CELL} ${GAP} pl-5 font-normal`}>
        <div className="flex gap-3">
          <span className="mt-1.5 max-[480px]:hidden">
            <ProviderLogo provider={account.provider} />
          </span>
          <div className="min-w-0 leading-snug">
            {/* The button covers the whole row. */}
            <button
              type="button"
              className="line-clamp-2 cursor-pointer text-left font-semibold break-words after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
              onClick={open}
            >
              {account.alias}
            </button>
            <p className="text-xs text-muted">{providerOf(account.provider)}</p>
            <div className="mt-1 text-xs empty:hidden">
              <BackAt account={account} now={now} />
            </div>
            <div className="text-xs text-muted sm:hidden">{age}</div>
            {account.windows.length === 0 && account.error === null && (
              <p className="text-xs text-muted">{t("account.noData")}</p>
            )}
            <div className="text-xs">
              <SyncProblemText account={account} />
            </div>
            {account.error === "auth_expired" &&
              (connection === "browser" || connection === "key") && (
                <Button
                  className="relative z-10 mt-1.5"
                  aria-label={t(
                    connection === "browser" ? "account.signInAgainTo" : "account.replaceKeyOf",
                    { name: account.alias },
                  )}
                  onClick={open}
                >
                  {t(connection === "browser" ? "account.signInAgain" : "account.replaceKey")}
                </Button>
              )}
          </div>
        </div>
      </th>
      {columns.map((quotas, index) => (
        // The columns are the same in every row and never change places.
        <td key={index} className={`${CELL} ${GAP}`}>
          <div className="flex flex-col gap-2.5">
            {quotas.map((quota) => (
              <Meter key={quota.id} quota={quota} now={now} quiet={used && quota.left !== 0} />
            ))}
            {quotas.length === 0 && (
              <span className="text-line-strong">
                <span aria-hidden="true">{"\u2013"}</span>
                <span className="sr-only">{t("table.none")}</span>
              </span>
            )}
          </div>
        </td>
      ))}
      <td className={`${CELL} text-right text-xs text-muted sm:pr-5`}>
        <div className="mt-0.5 flex flex-col items-end gap-0.5 max-sm:hidden">{age}</div>
      </td>
    </tr>
  );
}

function Meter({ quota, now, quiet }: { quota: QuotaView; now: number; quiet: boolean }) {
  const nameOf = useWindowName();
  const label = [quota.group, quota.name.kind === "other" ? nameOf(quota.name) : null]
    .filter((part) => part !== null)
    .join(", ");
  return (
    <div className="flex flex-col gap-1.5">
      {label !== "" && <span className="truncate text-xs text-muted">{label}</span>}
      <QuotaText left={quota.left} large quiet={quiet} />
      <QuotaBar left={quota.left} quiet={quiet} />
      {/* Without a value, the age already says why. */}
      {quota.left !== null && (
        <span className="text-xs text-muted first-letter:uppercase">
          <ResetCountdown quota={quota} now={now} short />
        </span>
      )}
    </div>
  );
}
