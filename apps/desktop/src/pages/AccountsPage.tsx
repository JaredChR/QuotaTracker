import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ProviderLogo } from "../components/ProviderLogo";
import { useProviderName } from "../components/quota";
import { WHOLE_ROW } from "../components/ui";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { NoAccounts } from "./OverviewPage";
import { problemOf } from "../model";

interface Props {
  overview: Overview;
  onOpen: (id: string) => void;
  onAdd: () => void;
}

export function AccountsPage({ overview: { accounts }, onOpen, onAdd }: Props) {
  const { t } = useTranslation();
  const nameOf = useProviderName();
  if (accounts.length === 0) return <NoAccounts onAdd={onAdd} />;
  return (
    <table className="-mx-5 w-[calc(100%+40px)] border-separate border-spacing-0 border-t border-line text-left">
      <thead className="sr-only">
        <tr>
          <th>{t("accounts.name")}</th>
          <th>{t("accounts.state")}</th>
        </tr>
      </thead>
      <tbody>
        {accounts.map((account) => (
          <tr
            key={account.id}
            className="relative *:border-b *:border-line focus-within:bg-card hover:bg-card"
          >
            <th scope="row" className="py-2.5 pl-5 font-normal">
              <span className="flex items-center gap-3">
                <ProviderLogo provider={account.provider} />
                <span className="min-w-0 leading-tight">
                  <button
                    type="button"
                    aria-label={t("accounts.openNamed", { name: account.alias })}
                    className={`block text-left font-semibold break-words ${WHOLE_ROW}`}
                    onClick={() => {
                      onOpen(account.id);
                    }}
                  >
                    {account.alias}
                  </button>
                  <span className="text-xs text-muted">{nameOf(account.provider)}</span>
                </span>
              </span>
            </th>
            <td className="pr-5 pl-3 text-muted">
              <span className="flex items-center justify-end gap-3">
                <span className="inline-block text-right first-letter:uppercase">
                  <State account={account} />
                </span>
                <ChevronRight aria-hidden="true" size={15} className="-mr-1 shrink-0" />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Only what is out of the ordinary. */
function State({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  if (account.error !== null)
    return (
      <span className="text-critical">
        {t(`problem.${problemOf(account.error, account.provider)}`)}
      </span>
    );
  if (account.paused) return t("account.paused");
  if (account.manual) return t("source.manual");
  return account.observedAt === null ? t("fresh.never") : null;
}
