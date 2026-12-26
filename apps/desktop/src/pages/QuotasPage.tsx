import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AccountList } from "../components/AccountList";
import { Alerts } from "../components/Alerts";
import { Button, EmptyState, NOTICE } from "../components/ui";
import type { Overview } from "../generated/Overview";

interface Props {
  overview: Overview;
  now: number;
  /** The account that is open next to the list. */
  selected: string | undefined;
  onOpen: (id: string) => void;
  onAdd: () => void;
}

/** What is left in every account and when it comes back, without a click. */
export function QuotasPage({ overview, now, selected, onOpen, onAdd }: Props) {
  const { accounts } = overview;
  const { t } = useTranslation();
  if (accounts.length === 0)
    return (
      <EmptyState
        title={t("empty.title")}
        body={t("empty.body")}
        action={
          <Button look="primary" onClick={onAdd}>
            {t("nav.add")}
          </Button>
        }
      />
    );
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
      <AccountList accounts={accounts} now={now} selected={selected} onOpen={onOpen} />
    </>
  );
}
