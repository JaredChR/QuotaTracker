import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { providerName } from "./model";
import type { AccountView } from "./generated/AccountView";
import type { CommandError } from "./generated/CommandError";
import type { Overview } from "./generated/Overview";
import type { SyncResult } from "./generated/SyncResult";
import { listOverview, onOverviewChanged, syncAccount } from "./ipc";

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

/** How a sync ended for the user. The core refuses one that comes right after another. */
type Ending = Exclude<SyncResult, "too_soon"> | "recent" | "just_tried";

/** Starts syncs, tells which accounts are still at it, and says in one sentence how they ended. */
export function useSync(accounts: AccountView[]): {
  /** The accounts that have not answered yet. */
  syncing: ReadonlySet<string>;
  /** What the foot of the page says. A sync that goes on stays, and the rows keep every problem. */
  status: { text: string; stays: boolean; look?: "busy" | "good" | "bad" };
  /** Without `id`, every account that has something to sync. */
  sync: (id?: string) => void;
} {
  const { t } = useTranslation();
  const [batch, setBatch] = useState<{ waiting: string[]; ended: Ending[] }>();
  const { waiting = [], ended = [] } = batch ?? {};
  const running = waiting.length > 0;
  const sync = (id?: string) => {
    if (running) return;
    const chosen = accounts.filter((account) =>
      id === undefined ? !account.manual && !account.paused : account.id === id,
    );
    setBatch({ waiting: chosen.map((account) => account.id), ended: [] });
    for (const account of chosen)
      void syncAccount(account.id)
        .catch((): SyncResult => "failed")
        .then((result) => {
          // The values are only recent when the last attempt worked.
          const early = account.error === null ? "recent" : "just_tried";
          const ending = result === "too_soon" ? early : result;
          setBatch((now) => ({
            waiting: (now?.waiting ?? []).filter((other) => other !== account.id),
            ended: [...(now?.ended ?? []), ending],
          }));
        });
  };
  const syncing = new Set(waiting);
  if (batch === undefined) return { syncing, status: { text: "", stays: false }, sync };
  if (running) {
    const total = waiting.length + ended.length;
    const text =
      total === 1 ? t("sync.running") : t("sync.progress", { done: ended.length, total });
    return { syncing, status: { text, stays: true, look: "busy" }, sync };
  }
  const result = worst(ended);
  const good = result === "updated" || result === "recent";
  const look = good ? "good" : result === "skipped" || result === "nothing" ? undefined : "bad";
  return {
    syncing,
    status: { text: t(`sync.${result}`), stays: false, ...(look && { look }) },
    sync,
  };
}

/** What the user most needs to know about several results. */
export function worst(results: Ending[]): Ending | "nothing" {
  const order: Ending[] = ["failed", "rate_limited", "just_tried", "updated", "recent", "skipped"];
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
