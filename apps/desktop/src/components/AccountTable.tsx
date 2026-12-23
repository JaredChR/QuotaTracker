import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { QuotaView } from "../generated/QuotaView";
import { connectionOf, inOrder, isWaiting, limitColumns, statusOf } from "../model";
import { formatDuration } from "../time";
import { Eye } from "./Eye";
import { ProviderLogo } from "./ProviderLogo";
import {
  FreshnessBadge,
  QuotaBar,
  QuotaText,
  ResetCountdown,
  SourceBadge,
  SyncProblemText,
  useProviderName,
  useWindowName,
} from "./quota";
import { Button, WHOLE_ROW } from "./ui";

interface Props {
  accounts: AccountView[];
  now: number;
  onOpen: (id: string) => void;
  /** The recommended account, which goes first. */
  best?: string | undefined;
}

/** Every account with one column for each kind of limit, so that the same limits can be compared. */
export function AccountTable({ accounts, now, onOpen, best }: Props) {
  const { t, i18n } = useTranslation();
  const columns = limitColumns(accounts);
  return (
    <table className="-mx-5 w-[calc(100%+40px)] table-fixed border-separate border-spacing-0 text-left">
      <thead className="text-xs text-muted *:*:sticky *:*:top-0 *:*:z-20 *:*:border-b *:*:border-line *:*:bg-bg *:*:py-2 *:*:align-bottom *:*:font-normal">
        <tr>
          <th className="w-[34%] pr-2 pl-5 sm:w-52 md:w-58">{t("accounts.name")}</th>
          {columns.map(({ kind, minutes }) => (
            <th key={kind} className={GAP}>
              {kind === "rolling" && minutes !== undefined
                ? t("table.hours", { duration: formatDuration(minutes * 60_000, i18n.language) })
                : t(`table.${kind}`)}
            </th>
          ))}
          {/* Narrow windows have no room for it, and show the age under the name. */}
          <th className="text-right max-md:w-0 md:w-36 md:pr-5">
            <span className="max-md:hidden">{t("table.age")}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {inOrder(accounts, best).map((account) => (
          <Row
            key={account.id}
            account={account}
            columns={columns.map(({ of }) => of(account))}
            now={now}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}

const CELL = "border-b border-line py-2.5";
const GAP = "pr-3 sm:pr-5";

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
  const { left, window: decides } = account.summary;
  const status = statusOf(left);
  // Nothing else in a used up account can be used, so only the limit that stops it stands out.
  const used = status === "exhausted";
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
        <div className="flex items-center gap-2 sm:gap-3">
          <Eye left={left} />
          <span className="max-[480px]:hidden">
            <ProviderLogo provider={account.provider} />
          </span>
          <div className="min-w-0 leading-snug">
            {/* The button covers the whole row, so its hint explains the eye anywhere on it. */}
            <button
              type="button"
              title={t(`status.${status}`)}
              className={`line-clamp-2 text-left font-semibold break-words ${WHOLE_ROW} ${used || left === null ? "text-muted" : ""}`}
              onClick={open}
            >
              {account.alias}
            </button>
            <p className="text-xs text-muted">{providerOf(account.provider)}</p>
            <div className="text-xs text-muted md:hidden">{age}</div>
            {account.windows.length === 0 && account.error === null && (
              <p className="text-xs text-muted">
                {t(isWaiting(account) ? "account.waiting" : "account.noData")}
              </p>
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
              <Meter
                key={quota.id}
                quota={quota}
                now={now}
                decides={quota.id === decides}
                quiet={used && quota.left !== 0}
              />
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
      <td className={`${CELL} text-right text-xs text-muted md:pr-5`}>
        <div className="flex flex-col items-end gap-0.5 max-md:hidden">{age}</div>
      </td>
    </tr>
  );
}

function Meter({
  quota,
  now,
  decides,
  quiet,
}: {
  quota: QuotaView;
  now: number;
  /** This limit is what stops the account first. */
  decides: boolean;
  quiet: boolean;
}) {
  const nameOf = useWindowName();
  const label = [quota.group, quota.name.kind === "other" ? nameOf(quota.name) : null]
    .filter((part) => part !== null)
    .join(", ");
  return (
    <div className="flex flex-col gap-1">
      {label !== "" && <span className="truncate text-xs text-muted">{label}</span>}
      <div className="flex min-h-7.5 flex-wrap items-baseline justify-between gap-x-2">
        <QuotaText left={quota.left} size={decides ? "large" : "small"} quiet={quiet} />
        {/* Without a value, the age already says why. */}
        {quota.left !== null && (
          <span className={`text-xs ${quota.left === 0 ? "" : "text-muted"}`}>
            <ResetCountdown quota={quota} now={now} short={quota.left === 0 ? "moment" : "time"} />
          </span>
        )}
      </div>
      <QuotaBar left={quota.left} decides={decides} quiet={quiet} />
    </div>
  );
}
