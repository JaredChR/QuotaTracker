import { useTranslation } from "react-i18next";

import { cancelSignIn } from "../ipc";
import { Button } from "./console";

/** Shown while the browser has the sign-in page. Cancelling ends the command that waits for it. */
export function WaitingForBrowser() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status">{t("signIn.waiting")}</p>
      <Button onClick={() => void cancelSignIn().catch(() => undefined)}>
        {t("signIn.cancel")}
      </Button>
    </div>
  );
}
