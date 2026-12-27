import { Check, CloudOff, Download, RefreshCw } from "lucide-react";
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
import { Button, FormError, NOTICE, Row, Switch } from "./ui";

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
        look="primary"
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

/** Asks once whether to look for new versions. Later it only appears when there is one. */
export function UpdateNotice({ updates, ask }: { updates: Updates; ask: boolean }) {
  const { t } = useTranslation();
  const { busy, error, setAutomatic } = useAutomatic(updates);
  const { view } = updates;
  if (view?.available != null)
    return (
      <div className={NOTICE}>
        <span role="status" className="mr-auto">
          {t("updates.available", { version: view.available })}
        </span>
        <Install version={view.available} />
      </div>
    );
  if (!ask || view?.automatic !== null) return null;
  return (
    <div role="group" aria-label={t("updates.title")} className={NOTICE}>
      <span className="mr-auto">{t("updates.ask")}</span>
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

/** Whether this is the newest version, in words that need no knowledge of how it is checked. */
export function UpdateSettings({
  updates,
  version,
  now,
}: {
  updates: Updates;
  version: string | undefined;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const automatic = useAutomatic(updates);
  const check = useCommand();
  const { view, setView } = updates;
  if (view === undefined) return null;
  const known = version === undefined ? "" : t("app.version", { version });
  const checked =
    view.checkedAt === null
      ? undefined
      : t("updates.checked", { date: formatMoment(view.checkedAt, now, i18n.language) });
  const failed = check.code !== undefined;
  const [title, note] = check.busy
    ? [t("updates.checking"), known]
    : failed
      ? [t("updates.unchecked"), t(check.code === "offline" ? "updates.offline" : "updates.later")]
      : view.available !== null
        ? [t("updates.available", { version: view.available }), known]
        : checked !== undefined
          ? [t("updates.latest"), [known, checked].filter(Boolean).join(" \u00b7 ")]
          : [known, t("updates.never")];
  const Icon = check.busy
    ? RefreshCw
    : failed
      ? CloudOff
      : view.available !== null
        ? Download
        : Check;
  // A signature that is not valid is a warning, not a check that can wait.
  const refused = check.code === "update_refused";
  return (
    <>
      <Row>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-raised"
          >
            <Icon size={17} className={check.busy ? "motion-safe:animate-spin" : ""} />
          </span>
          <div role="status" className="min-w-0 flex-1 basis-48">
            <p className="font-semibold">{title}</p>
            {!refused && <p className="text-xs text-muted">{note}</p>}
          </div>
          {view.available !== null && !failed ? (
            <Install version={view.available} />
          ) : (
            <Button
              disabled={check.busy}
              onClick={() => {
                check.run(checkUpdates, setView);
              }}
            >
              {t("updates.check")}
            </Button>
          )}
        </div>
        {refused && <FormError text={check.error} />}
      </Row>
      <Row>
        <Switch
          label={t("updates.automatic")}
          note={t("updates.privacy")}
          disabled={automatic.busy}
          checked={view.automatic === true}
          onChange={automatic.setAutomatic}
        />
        <FormError text={automatic.error} />
      </Row>
    </>
  );
}
