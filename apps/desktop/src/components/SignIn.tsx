import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { SignInCode } from "../generated/SignInCode";
import { cancelSignIn, onSignInCode } from "../ipc";
import { Button } from "./ui";

/** Shown while the browser has the sign-in page. Cancelling ends the command that waits for it. */
export function WaitingForBrowser() {
  const { t } = useTranslation();
  const [request, setRequest] = useState<SignInCode>();
  useEffect(() => {
    const listening = onSignInCode(setRequest);
    return () => {
      void listening.then((stop) => {
        stop();
      });
    };
  }, []);
  return (
    <div className="flex flex-col items-start gap-2">
      <div role="status" className="flex flex-col gap-2">
        <p>{t("signIn.waiting")}</p>
        {request !== undefined && (
          <>
            <p className="max-w-prose">{t("signIn.code", { page: request.page })}</p>
            <p className="font-mono text-xl font-bold tracking-widest text-accent select-all">
              {request.code}
            </p>
          </>
        )}
      </div>
      <Button onClick={() => void cancelSignIn().catch(() => undefined)}>
        {t("signIn.cancel")}
      </Button>
    </div>
  );
}
