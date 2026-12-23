import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AdvisedAccounts } from "../components/Advisor";
import { Alerts } from "../components/Alerts";
import { useWindowName } from "../components/quota";
import { Button, EmptyState, NOTICE } from "../components/ui";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";

interface Props {
  overview: Overview;
  now: number;
  onOpen: (id: string) => void;
  onAdd: () => void;
}

export function NoAccounts({ onAdd }: { onAdd: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={t("empty.title")}
      body={t("empty.body")}
      action={
        <Button look="primary" onClick={onAdd}>
          {t("empty.action")}
        </Button>
      }
    />
  );
}

/** Answers "which account can I use now, and when does the rest come back?" without a click. */
export function OverviewPage({ overview, now, onOpen, onAdd }: Props) {
  const { accounts } = overview;
  const { t } = useTranslation();
  if (accounts.length === 0) return <NoAccounts onAdd={onAdd} />;
  const synced = accounts.filter(({ manual }) => !manual);
  const offline = synced.length > 0 && synced.every(({ error }) => error === "offline");
  return (
    <>
      {offline && (
        <p role="status" className={NOTICE}>
          <WifiOff aria-hidden="true" size={16} className="text-warn" />
          <strong className="font-semibold">{t("offline.title")}</strong>
          <span>{t("offline.body")}</span>
        </p>
      )}
      <Alerts overview={overview} now={now} onOpen={onOpen} />
      <AdvisedAccounts overview={overview} now={now} onOpen={onOpen} />
    </>
  );
}

/** Name of the limit that decides, and whether some other limit is unknown. */
export function DecidingWindow({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  const nameOf = useWindowName();
  const quota = account.windows.find(({ id }) => id === account.summary.window);
  if (quota === undefined) return null;
  const limit = nameOf(quota.name);
  const name = quota.group === null ? limit : `${quota.group}, ${limit}`;
  return account.summary.incomplete ? t("overview.incomplete", { name }) : name;
}
