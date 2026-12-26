import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { providerName } from "./model";
import type { CommandError } from "./generated/CommandError";
import type { Overview } from "./generated/Overview";
import type { SyncResult } from "./generated/SyncResult";
import { listOverview, onOverviewChanged, syncAccounts } from "./ipc";

/**
 * The accounts as the core sees them. It reads them again after each change and each minute, because values
 * also change with time: a limit that starts again is no longer known.
 */
export function useOverview(now: number): { overview: Overview | undefined; failed: boolean } {
  const [state, setState] = useState<{ overview?: Overview; failed: boolean }>({ failed: false });
  const latest = useRef(0);

  const read = useCallback(() => {
    const turn = ++latest.current;
    listOverview().then(
      (overview) => {
        // A slow old answer must not replace a newer one.
        if (turn === latest.current) setState({ overview, failed: false });
      },
      () => {
        if (turn === latest.current) setState({ failed: true });
      },
    );
  }, []);

  useEffect(read, [read, now]);
  useEffect(() => {
    const stop = onOverviewChanged(read);
    return () => {
      void stop.then((unlisten) => {
        unlisten();
      });
    };
  }, [read]);

  return { overview: state.overview, failed: state.failed };
}

/** Starts syncs and says in one sentence how they ended. */
export function useSync(): {
  syncing: boolean;
  /** The account of the last sync, if it was only one. */
  target: string | undefined;
  message: string;
  /** The message says that everything is up to date. */
  good: boolean;
  /** Something went wrong, so the message stays until the next sync. Any other one is soon out of date. */
  stays: boolean;
  sync: (id?: string) => void;
} {
  const { t } = useTranslation();
  const [syncing, setSyncing] = useState(false);
  const [target, setTarget] = useState<string>();
  const [result, setResult] = useState<ReturnType<typeof worst> | "running">();
  const sync = useCallback(
    (id?: string) => {
      if (syncing) return;
      setSyncing(true);
      setTarget(id);
      setResult("running");
      syncAccounts(id ?? null)
        .then(
          (results) => {
            setResult(worst(results));
          },
          () => {
            setResult("failed");
          },
        )
        .finally(() => {
          setSyncing(false);
        });
    },
    [syncing],
  );
  const message = result === undefined ? "" : t(`sync.${result}`);
  return { syncing, target, message, good: result === "updated", stays: STAYS.has(result), sync };
}

const STAYS = new Set<SyncResult | "nothing" | "running" | undefined>([
  "running",
  "failed",
  "rate_limited",
]);

/** What the user most needs to know about several results. */
export function worst(results: SyncResult[]): SyncResult | "nothing" {
  const order: SyncResult[] = ["failed", "rate_limited", "updated", "too_soon", "skipped"];
  return order.find((result) => results.includes(result)) ?? "nothing";
}

const ERRORS: Record<CommandError, true> = {
  storage: true,
  window: true,
  not_found: true,
  duplicate: true,
  invalid_name: true,
  cancelled: true,
  busy: true,
  invalid_key: true,
  key_in_use: true,
  key_rejected: true,
  not_entitled: true,
  offline: true,
  provider: true,
  credentials: true,
  no_values: true,
  invalid_percent: true,
  invalid_reset: true,
  invalid_time: true,
  deletion_stopped: true,
  cli_missing: true,
  cli_outdated: true,
  sign_in_failed: true,
  unprotected: true,
  account_in_use: true,
  other_account: true,
  session_open: true,
  autostart: true,
  invalid_plan: true,
  export: true,
  update_failed: true,
  update_refused: true,
};

/** The cause of a failed command. Anything unexpected is a defect, not a cause of the user. */
export function errorCode(error: unknown): CommandError | "unknown" {
  return typeof error === "string" && error in ERRORS ? (error as CommandError) : "unknown";
}

/** Runs one command at a time and keeps its error, which can name the provider. */
export function useCommand(provider = ""): {
  busy: boolean;
  error: string | undefined;
  code: ReturnType<typeof errorCode> | undefined;
  run: <T>(command: () => Promise<T>, done?: (value: T) => void) => void;
  /** Forgets the error. */
  clear: () => void;
} {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<ReturnType<typeof errorCode>>();
  const run = <T>(command: () => Promise<T>, done?: (value: T) => void) => {
    if (busy) return;
    setBusy(true);
    setCode(undefined);
    command()
      .then(
        (value) => {
          setBusy(false);
          done?.(value);
        },
        (cause: unknown) => {
          setBusy(false);
          setCode(errorCode(cause));
        },
      )
      .catch(() => {
        setCode("unknown");
      });
  };
  return {
    busy,
    code,
    error:
      code && t(`error.${code}`, { provider: providerName(provider) ?? t("error.theProvider") }),
    run,
    clear: () => {
      setCode(undefined);
    },
  };
}
