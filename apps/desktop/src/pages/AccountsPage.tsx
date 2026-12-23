import { ChevronRight, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ProviderLogo } from "../components/ProviderLogo";
import { useProviderName } from "../components/quota";
import { Button } from "../components/ui";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { NoAccounts } from "./OverviewPage";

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
    <div className="flex max-w-3xl flex-col items-start gap-4">
      <table className="w-full rounded-xl border border-separate border-spacing-0 border-line bg-card text-left">
        <thead className="sr-only">
          <tr>
            <th>{t("accounts.name")}</th>
            <th>{t("accounts.state")}</th>
            <th>{t("accounts.actions")}</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => (
            <tr key={account.id} className="*:border-line not-first:*:border-t">
              <th scope="row" className="py-3 pl-4 font-normal">
                <span className="flex items-center gap-3">
                  <ProviderLogo provider={account.provider} />
                  <span className="min-w-0 leading-tight">
                    <span className="block font-semibold break-words">{account.alias}</span>
                    <span className="text-[13px] text-muted">{nameOf(account.provider)}</span>
                  </span>
                </span>
              </th>
              <td className="px-3 text-[13px] text-muted">
                <span className="inline-block first-letter:uppercase">
                  <State account={account} />
                </span>
              </td>
              <td className="pr-2 text-right">
                <Button
                  look="plain"
                  aria-label={t("accounts.openNamed", { name: account.alias })}
                  onClick={() => {
                    onOpen(account.id);
                  }}
                >
                  {t("accounts.open")}
                  <ChevronRight aria-hidden="true" size={15} />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button look="primary" onClick={onAdd}>
        <Plus aria-hidden="true" size={16} />
        {t("accounts.add")}
      </Button>
    </div>
  );
}

function State({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  if (account.error !== null)
    return <span className="text-critical">{t(`problem.${account.error}`)}</span>;
  if (account.paused) return t("account.paused");
  if (account.manual) return t("source.manual");
  return account.observedAt === null ? t("fresh.never") : t("accounts.connected");
}
