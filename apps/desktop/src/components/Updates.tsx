import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { UpdateView } from "../generated/UpdateView";
import {
  checkUpdates,
  getUpdates,
  installUpdate,
  onUpdateChanged,
  setAutomaticUpdates,
} from "../ipc";
import { useCommand } from "../overview";
import { formatMoment } from "../time";
import { Button, FormError } from "./console";

/** What is known about new versions, and how to change the daily check. */
export function useUpdates() {
  const [view, setView] = useState<UpdateView>();
  const read = useCallback(() => {
    getUpdates().then(setView, () => undefined);
  }, []);
  useEffect(() => {
    read();
    const stop = onUpdateChanged(read);
    return () => {
      void stop.then((unlisten) => {
        unlisten();
      });
    };
  }, [read]);
  return { view, setView };
}

type Updates = ReturnType<typeof useUpdates>;

function useAutomatic({ view, setView }: Updates) {
  const { busy, error, run } = useCommand();
  const setAutomatic = (automatic: boolean) => {
    run(
      () => setAutomaticUpdates(automatic),
      () => {
        if (view !== undefined) setView({ ...view, automatic });
      },
    );
  };
  return { busy, error, setAutomatic };
}

/** Downloads the new version and opens the app again. */
function Install({ version }: { version: string }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  return (
    <>
      <Button
        primary
        disabled={busy}
        onClick={() => {
          run(installUpdate);
        }}
      >
        {t("updates.install", { version })}
      </Button>
      {busy && <span role="status">{t("updates.installing")}</span>}
      <FormError text={error} />
    </>
  );
}

const NOTICE = "flex flex-wrap items-center gap-2 border border-line p-2";

/** Asks once whether to look for new versions. Later it only appears when there is one. */
export function UpdateNotice({ updates, ask }: { updates: Updates; ask: boolean }) {
  const { t } = useTranslation();
  const { busy, error, setAutomatic } = useAutomatic(updates);
  const { view } = updates;
  if (view?.available != null)
    return (
      <div className={NOTICE}>
        <span role="status" className="px-1.5">
          {t("updates.available", { version: view.available })}
        </span>
        <Install version={view.available} />
      </div>
    );
  if (!ask || view?.automatic !== null) return null;
  return (
    <div role="group" aria-label={t("updates.title")} className={NOTICE}>
      <span className="px-1.5">{t("updates.ask")}</span>
      {([true, false] as const).map((answer) => (
        <Button
          key={String(answer)}
          disabled={busy}
          onClick={() => {
            setAutomatic(answer);
          }}
        >
          {t(answer ? "updates.yes" : "updates.no")}
        </Button>
      ))}
      <FormError text={error} />
    </div>
  );
}

export function UpdateSettings({ updates, now }: { updates: Updates; now: number }) {
  const { t, i18n } = useTranslation();
  const automatic = useAutomatic(updates);
  const check = useCommand();
  const { view, setView } = updates;
  if (view === undefined) return null;
  return (
    <>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-4 accent-accent"
          disabled={automatic.busy}
          checked={view.automatic === true}
          onChange={(event) => {
            automatic.setAutomatic(event.target.checked);
          }}
        />
        {t("updates.automatic")}
      </label>
      <FormError text={automatic.error} />
      <p className="max-w-prose text-muted">{t("updates.privacy")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={check.busy}
          onClick={() => {
            check.run(checkUpdates, setView);
          }}
        >
          {t("updates.check")}
        </Button>
        {view.available !== null && <Install version={view.available} />}
        <span role="status">
          {check.busy
            ? t("updates.checking")
            : check.error !== undefined
              ? ""
              : view.available !== null
                ? t("updates.available", { version: view.available })
                : view.checkedAt !== null &&
                  t("updates.latest", { date: formatMoment(view.checkedAt, now, i18n.language) })}
        </span>
      </div>
      <FormError text={check.error} />
    </>
  );
}
