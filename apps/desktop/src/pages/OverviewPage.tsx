import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AccountTable } from "../components/AccountTable";
import { Alerts } from "../components/Alerts";
import { useLimitName } from "../components/quota";
import { Button, EmptyState, NOTICE } from "../components/ui";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { decidingWindow } from "../model";

interface Props {
  overview: Overview;
  now: number;
  /** The recommended account. */
  best: string | undefined;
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
export function OverviewPage({ overview, now, best, onOpen, onAdd }: Props) {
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
      <AccountTable accounts={accounts} now={now} best={best} onOpen={onOpen} />
    </>
  );
}

/** Name of the limit that decides, and whether some other limit is unknown. */
export function DecidingWindow({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  const nameOf = useLimitName();
  const quota = decidingWindow(account);
  if (quota === undefined) return null;
  const name = nameOf(quota);
  return account.summary.incomplete ? t("overview.incomplete", { name }) : name;
}
