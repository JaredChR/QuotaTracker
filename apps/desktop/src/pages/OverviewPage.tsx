import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AdvisedAccounts } from "../components/Advisor";
import { Alerts } from "../components/Alerts";
import { useLimitName, useProviderName } from "../components/quota";
import { Button, EmptyState, NOTICE } from "../components/ui";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { nextBack } from "../model";
import { formatDuration } from "../time";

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

/** The answer in one sentence: how many accounts can be used, and which one comes back next. */
export function OverviewNote({ accounts, now }: { accounts: AccountView[]; now: number }) {
  const { t, i18n } = useTranslation();
  const providerOf = useProviderName();
  const next = nextBack(accounts, now);
  return (
    <p className="text-muted">
      {t("overview.usable", {
        usable: accounts.filter(({ summary }) => (summary.left ?? 0) > 0).length,
        total: accounts.length,
      })}
      {next?.summary.resetsAt != null &&
        ` ${t("overview.next", {
          account: `${providerOf(next.provider)} ${next.alias}`,
          duration: formatDuration(next.summary.resetsAt - now, i18n.language),
        })}`}
    </p>
  );
}

/** Name of the limit that decides, and whether some other limit is unknown. */
export function DecidingWindow({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  const nameOf = useLimitName();
  const quota = account.windows.find(({ id }) => id === account.summary.window);
  if (quota === undefined) return null;
  const name = nameOf(quota);
  return account.summary.incomplete ? t("overview.incomplete", { name }) : name;
}
