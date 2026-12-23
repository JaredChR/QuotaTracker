import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { StatusLineView } from "../generated/StatusLineView";
import { reconnectStatusLine, statusLineChange } from "../ipc";
import { errorCode, useCommand } from "../overview";
import { Button, FormError } from "./ui";

/** `undefined` while it loads, and `null` when Claude Code already runs Argos. */
function useStatusLineChange() {
  const [change, setChange] = useState<StatusLineView | null>();
  const [error, setError] = useState<ReturnType<typeof errorCode>>();
  useEffect(() => {
    let current = true;
    statusLineChange().then(
      (value) => {
        if (current) setChange(value);
      },
      (cause: unknown) => {
        if (current) setError(errorCode(cause));
      },
    );
    return () => {
      current = false;
    };
  }, []);
  return { change, setChange, error };
}

/** The exact change to the settings of Claude Code, before the user accepts it. */
export function StatusLineChange({ onReady }: { onReady: () => void }) {
  const { t } = useTranslation();
  const { change, error } = useStatusLineChange();
  useEffect(() => {
    if (change !== undefined) onReady();
  }, [change, onReady]);
  if (error !== undefined)
    return <FormError text={t(`error.${error}`, { provider: "Claude Code" })} />;
  return change ? <Change change={change} /> : null;
}

/** Offers to connect again when Claude Code does not run Argos any more. */
export function StatusLineRepair() {
  const { t } = useTranslation();
  const { change, setChange, error } = useStatusLineChange();
  const command = useCommand("anthropic-claude");
  if (change === null) return null;
  if (error !== undefined)
    return <FormError text={t(`error.${error}`, { provider: "Claude Code" })} />;
  if (change === undefined) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-critical">{t("statusLine.lost")}</p>
      <Change change={change} />
      <FormError text={command.error} />
      <Button
        disabled={command.busy}
        onClick={() => {
          command.run(reconnectStatusLine, () => {
            setChange(null);
          });
        }}
      >
        {t("statusLine.reconnect")}
      </Button>
    </div>
  );
}

function Change({ change }: { change: StatusLineView }) {
  const { t } = useTranslation();
  return (
    <div className="flex w-full max-w-prose flex-col gap-1.5 rounded-md border border-line bg-card p-3">
      <p>{t("statusLine.change")}</p>
      <p className="break-all text-muted">{change.file}</p>
      <code className="font-mono text-[13px] break-all">{`"statusLine": ${change.after}`}</code>
      <p className="text-muted">
        {change.before === null
          ? t("statusLine.none")
          : t("statusLine.kept", { command: change.before })}
      </p>
    </div>
  );
}
