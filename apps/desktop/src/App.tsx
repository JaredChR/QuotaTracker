import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { getAppInfo } from "./ipc";

export function App() {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string>();

  useEffect(() => {
    let active = true;
    getAppInfo().then(
      (info) => {
        if (active) setVersion(info.version);
      },
      () => {
        // The version is informative only; the page is complete without it.
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="grid min-h-screen place-content-center gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold">{t("empty.title")}</h1>
      <p className="text-text-muted">{t("empty.body")}</p>
      {version !== undefined && (
        <p className="text-xs text-text-muted">{t("app.version", { version })}</p>
      )}
    </main>
  );
}
