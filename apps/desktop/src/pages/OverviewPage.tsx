import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Advisor } from "../components/Advisor";
import { Alerts } from "../components/Alerts";
import { Button, EmptyState, Section } from "../components/console";
import { ProviderGroup, QuotaText, useWindowName } from "../components/quota";
import type { AccountView } from "../generated/AccountView";
import type { Overview } from "../generated/Overview";
import { byProvider, nextResets, providerName, usableNow } from "../model";
import { formatDuration, formatMoment } from "../time";

const SHOWN_RESETS = 3;

interface Props {
  overview: Overview;
  now: number;
  onOpen: (id: string) => void;
  onAdd: () => void;
}

export function useProviderName(): (provider: string) => string {
  const { t } = useTranslation();
  return (provider) => providerName(provider) ?? t("provider.other");
}

export function NoAccounts({ onAdd }: { onAdd: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={t("empty.title")}
      body={t("empty.body")}
      action={
        <Button primary onClick={onAdd}>
          {t("empty.action")}
        </Button>
      }
    />
  );
}

/** Answers "which account can I use now, and when does the rest come back?" without a click. */
export function OverviewPage({ overview, now, onOpen, onAdd }: Props) {
  const { accounts } = overview;
  const { t, i18n } = useTranslation();
  const nameOf = useProviderName();
  if (accounts.length === 0) return <NoAccounts onAdd={onAdd} />;
  const usable = usableNow(accounts);
  const resets = nextResets(accounts, now).slice(0, SHOWN_RESETS);
  const synced = accounts.filter(({ manual }) => !manual);
  const offline = synced.length > 0 && synced.every(({ error }) => error === "offline");
  return (
    <>
      {offline && (
        <p role="status" className="border border-line-strong p-3">
          <strong>{t("offline.title")}</strong> {t("offline.body")}
        </p>
      )}
      <Alerts overview={overview} now={now} onOpen={onOpen} />
      <Section title={t("advisor.title")}>
        <Advisor overview={overview} now={now} />
      </Section>
      <div className="flex flex-wrap gap-x-8 gap-y-5">
        <Short title={t("overview.useNow")} empty={t("overview.nothingToUse")}>
          {usable.map((account) => (
            <ShortLine key={account.id} account={account} provider={nameOf(account.provider)}>
              <span className="flex flex-wrap justify-end gap-x-2">
                <QuotaText left={account.summary.left} />
                <span className="text-muted">
                  <DecidingWindow account={account} />
                </span>
              </span>
            </ShortLine>
          ))}
        </Short>
        <Short title={t("overview.nextResets")} empty={t("overview.noResets")}>
          {resets.map(({ account, at }) => (
            <ShortLine key={account.id} account={account} provider={nameOf(account.provider)}>
              <time
                className="font-semibold"
                dateTime={new Date(at).toISOString()}
                title={formatMoment(at, now, i18n.language)}
              >
                {formatDuration(at - now, i18n.language)}
              </time>
            </ShortLine>
          ))}
        </Short>
      </div>
      {byProvider(accounts).map(([provider, group]) => (
        <ProviderGroup
          key={provider}
          name={nameOf(provider)}
          accounts={group}
          now={now}
          onOpen={onOpen}
        />
      ))}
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
  const name = quota.group === null ? limit : `${quota.group} · ${limit}`;
  return account.summary.incomplete ? t("overview.incomplete", { name }) : name;
}

function Short({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <div className="flex-[1_1_280px]">
      <Section title={title}>
        {children.length > 0 ? (
          <ul className="flex flex-col gap-1">{children}</ul>
        ) : (
          <p className="text-muted">{empty}</p>
        )}
      </Section>
    </div>
  );
}

function ShortLine({
  account,
  provider,
  children,
}: {
  account: AccountView;
  provider: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-wrap justify-between gap-x-3">
      <span className="min-w-0 break-words">
        <span className="text-muted">{`${provider}/`}</span>
        {account.alias}
      </span>
      {children}
    </li>
  );
}
