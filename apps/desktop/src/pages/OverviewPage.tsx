import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Advisor } from "../components/Advisor";
import { Alerts } from "../components/Alerts";
import { AccountGrid, AccountName, useWindowName } from "../components/quota";
import { Button, EmptyState, NOTICE, Section } from "../components/ui";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { nextResets } from "../model";
import { formatDuration, formatMoment } from "../time";

const SHOWN_RESETS = 3;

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
      <Advisor overview={overview} now={now} />
      <Alerts overview={overview} now={now} onOpen={onOpen} />
      <Section title={t("nav.accounts")} bare>
        <AccountGrid accounts={accounts} now={now} onOpen={onOpen} />
      </Section>
      <Resets accounts={accounts} now={now} />
    </>
  );
}

function Resets({ accounts, now }: { accounts: AccountView[]; now: number }) {
  const { t, i18n } = useTranslation();
  const resets = nextResets(accounts, now).slice(0, SHOWN_RESETS);
  if (resets.length === 0) return null;
  return (
    <Section title={t("overview.nextResets")} bare>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3">
        {resets.map(({ account, at }) => (
          <li
            key={account.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-2.5"
          >
            <AccountName account={account} />
            <time
              className="font-semibold whitespace-nowrap"
              dateTime={new Date(at).toISOString()}
              title={formatMoment(at, now, i18n.language)}
            >
              {formatDuration(at - now, i18n.language)}
            </time>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Name of the limit that decides, and whether some other limit is unknown. */
export function DecidingWindow({ account }: { account: AccountView }) {
  const { t } = useTranslation();
  const nameOf = useWindowName();
  const quota = account.windows.find(({ id }) => id === account.summary.window);
  if (quota === undefined) return null;
  const limit = nameOf(quota.name);
  const name = quota.group === null ? limit : `${quota.group} · ${limit}`;
  return account.summary.incomplete ? t("overview.incomplete", { name }) : name;
}
