import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { SubscriptionView } from "../generated/SubscriptionView";
import { formatMoney, spendingOf } from "../insights";
import { exportHistory, listPlans } from "../ipc";
import { useCommand } from "../overview";
import { Button, FormError, Row } from "./ui";

/** What covers every account: the file with the history, and what the plans cost together. */
export function DataSettings() {
  const { t, i18n } = useTranslation();
  const { busy, error, run } = useCommand();
  const [path, setPath] = useState<string>();
  const [plans, setPlans] = useState<SubscriptionView[]>();
  useEffect(() => {
    listPlans().then(
      (all) => {
        setPlans(all.flatMap(({ subscription }) => subscription ?? []));
      },
      () => undefined,
    );
  }, []);
  return (
    <>
      <Row>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-52">
            <span id="export-history">{t("insights.export")}</span>
            <p className="text-xs text-muted">{t("insights.exportHelp")}</p>
          </div>
          <div role="group" aria-labelledby="export-history" className="flex gap-2">
            {(["csv", "json"] as const).map((format) => (
              <Button
                key={format}
                disabled={busy}
                onClick={() => {
                  setPath(undefined);
                  run(() => exportHistory(format), setPath);
                }}
              >
                {t(`insights.formats.${format}`)}
              </Button>
            ))}
          </div>
        </div>
        <FormError text={error} />
        <p role="status" className="text-xs break-all text-muted empty:hidden">
          {path !== undefined && t("insights.exported", { path })}
        </p>
      </Row>
      {plans !== undefined && (
        <Row>
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
            <span>{t("insights.plans")}</span>
            {plans.some(({ priceMinor }) => priceMinor !== null) ? (
              <ul className="font-semibold">
                {spendingOf(plans).map(({ currency, monthly, yearly }) => (
                  <li key={currency}>
                    {t("insights.total", {
                      monthly: formatMoney(monthly, currency, i18n.language),
                      yearly: formatMoney(yearly, currency, i18n.language),
                    })}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{t("insights.noPlans")}</p>
            )}
          </div>
        </Row>
      )}
    </>
  );
}
