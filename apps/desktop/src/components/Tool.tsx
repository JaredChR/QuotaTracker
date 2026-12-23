import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ToolView } from "../generated/ToolView";
import { acceptTool, getTool } from "../ipc";
import { useCommand } from "../overview";
import { Button, FormError } from "./ui";

/** The official program that Argos runs, and a warning when it is not the one of before. */
export function Tool({ provider }: { provider: string }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand(provider);
  const [tool, setTool] = useState<ToolView>();
  useEffect(() => {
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
  if (tool === undefined) return null;
  return (
    <>
      <p className="max-w-prose break-all text-muted">{t("tool.path", { path: tool.path })}</p>
      {tool.before !== null && (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-lg border border-warn p-3"
        >
          <p className="max-w-prose break-all">{t("tool.changed", { path: tool.before })}</p>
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
      )}
    </>
  );
}
