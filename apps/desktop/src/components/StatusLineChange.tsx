import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { StatusLineView } from "../generated/StatusLineView";
import { statusLineChange } from "../ipc";
import { errorCode } from "../overview";
import { FormError } from "./console";

/** The exact change to the settings of Claude Code, before the user accepts it. */
export function StatusLineChange({ onReady }: { onReady: () => void }) {
  const { t } = useTranslation();
  const [change, setChange] = useState<StatusLineView>();
  const [error, setError] = useState<ReturnType<typeof errorCode>>();
  useEffect(() => {
    let current = true;
    statusLineChange().then(
      (value) => {
        if (!current) return;
        setChange(value);
        onReady();
      },
      (cause: unknown) => {
        if (current) setError(errorCode(cause));
      },
    );
    return () => {
      current = false;
    };
  }, [onReady]);
  if (error !== undefined)
    return <FormError text={t(`error.${error}`, { provider: "Claude Code" })} />;
  if (change === undefined) return null;
  return (
    <div className="flex w-full max-w-prose flex-col gap-1.5 border border-line-strong p-3">
      <p>{t("statusLine.change")}</p>
      <p className="break-all text-muted">{change.file}</p>
      <code className="break-all">{`"statusLine": ${change.after}`}</code>
      <p className="text-muted">
        {change.before === null
          ? t("statusLine.none")
          : t("statusLine.kept", { command: change.before })}
      </p>
    </div>
  );
}
