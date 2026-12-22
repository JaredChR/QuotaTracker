import { useTranslation } from "react-i18next";

import { Button } from "../components/console";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { NoAccounts, useProviderName } from "./OverviewPage";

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
    <div className="flex flex-col items-start gap-4">
      <table className="w-full max-w-3xl text-left">
        <thead className="text-muted">
          <tr>
            <th className="pb-1 font-normal">{t("accounts.name")}</th>
            <th className="pb-1 font-normal">{t("accounts.provider")}</th>
            <th className="pb-1 font-normal">{t("accounts.state")}</th>
            <th className="pb-1">
              <span className="sr-only">{t("accounts.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => (
            <tr key={account.id} className="border-t border-line">
              <th scope="row" className="max-w-60 py-1.5 pr-3 font-semibold break-words">
                {account.alias}
              </th>
              <td className="pr-3">{nameOf(account.provider)}</td>
              <td className="pr-3">
                <State account={account} />
              </td>
              <td className="text-right">
                <Button
                  aria-label={t("accounts.openNamed", { name: account.alias })}
                  onClick={() => {
                    onOpen(account.id);
                  }}
                >
                  {t("accounts.open")}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button primary onClick={onAdd}>
        {t("accounts.add")}
      </Button>
    </div>
  );
}

function State({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  if (account.error !== null)
    return <span className="text-critical">{t(`problem.${account.error}`)}</span>;
  if (account.paused) return <span className="text-muted">{t("account.paused")}</span>;
  if (account.manual) return <span>{t("source.manual")}</span>;
  return account.observedAt === null ? t("fresh.never") : t("accounts.connected");
}
