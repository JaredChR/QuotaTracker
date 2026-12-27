import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ToolView } from "../generated/ToolView";
import { acceptTool, getTool } from "../ipc";
import { useCommand } from "../overview";
import { Button, FormError } from "./ui";

/** The official program that Argos runs for a provider. `undefined` without one. */
export function useTool(provider: string | undefined) {
  const [tool, setTool] = useState<ToolView>();
  useEffect(() => {
    if (provider === undefined) return;
    let current = true;
    getTool(provider).then(
      (value) => {
        if (current) setTool(value);
      },
      () => undefined, // The account already shows that the program is missing.
    );
    return () => {
      current = false;
    };
  }, [provider]);
  return { tool, setTool };
}

/** A warning when the program is not the one of before. */
export function ToolChanged({
  provider,
  tool,
  setTool,
}: { provider: string } & ReturnType<typeof useTool>) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand(provider);
  if (tool === undefined || tool.before === null) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-md border border-warn p-3">
      <p className="break-all">{t("tool.changed", { path: tool.before })}</p>
      <p className="text-xs break-all text-muted">{t("tool.path", { path: tool.path })}</p>
      <FormError text={error} />
      <Button
        disabled={busy}
        onClick={() => {
          run(
            () => acceptTool(provider),
            () => {
              setTool({ ...tool, before: null });
            },
          );
        }}
      >
        {t("tool.accept")}
      </Button>
    </div>
  );
}
