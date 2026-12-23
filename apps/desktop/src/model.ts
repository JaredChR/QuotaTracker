import type { AccountView } from "./generated/AccountView";
import type { QuotaView } from "./generated/QuotaView";
import type { SyncProblem } from "./generated/SyncProblem";
import type { WindowName } from "./generated/WindowName";

export type Level = "ok" | "warn" | "critical" | "exhausted" | "unknown";

export function levelOf(left: number | null): Level {
  if (left === null) return "unknown";
  if (left <= 0) return "exhausted";
  if (left <= 10) return "critical";
  if (left <= 25) return "warn";
  return "ok";
}

/** Providers that update alone, with the way in which each one connects. */
const CONNECTIONS = {
  "anthropic-claude": "existing",
  "openai-codex": "browser",
  "github-copilot": "browser",
  "google-antigravity": "existing",
  "opencode-go": "key",
} as const;
export type Automatic = keyof typeof CONNECTIONS;
export type Connection = (typeof CONNECTIONS)[Automatic] | "manual";

export const automatic = (provider: string): Automatic | "manual" =>
  Object.hasOwn(CONNECTIONS, provider) ? (provider as Automatic) : "manual";

export function connectionOf(provider: string): Connection {
  const known = automatic(provider);
  return known === "manual" ? known : CONNECTIONS[known];
}

/** The text of a failed sync. Argos cannot renew the session of a tool that the user already had. */
export const problemOf = (error: SyncProblem, provider: string) =>
  error === "auth_expired" && connectionOf(provider) === "existing" ? "tool_signed_out" : error;

/** The limits of an account. The name of a group of models only helps when there are several. */
export function shownWindows({ windows }: AccountView): QuotaView[] {
  const several = new Set(windows.map(({ group }) => group)).size > 1;
  return several ? windows : windows.map((quota) => ({ ...quota, group: null }));
}

/** The limit that stops an account first. */
export const decidingWindow = (account: AccountView) =>
  shownWindows(account).find(({ id }) => id === account.summary.window);

/** Names of products, which are not translated. The last one is any other provider. */
const PROVIDER_NAMES: Record<string, string> = {
  "anthropic-claude": "Claude",
  "openai-codex": "Codex",
  "github-copilot": "GitHub Copilot",
  "google-antigravity": "Antigravity",
  "opencode-go": "OpenCode Go",
  "gemini-web": "Gemini",
};
export const PROVIDERS = Object.keys(PROVIDER_NAMES);

/** `undefined` for the accounts of a provider without its own entry. */
export const providerName = (provider: string): string | undefined => PROVIDER_NAMES[provider];

export type Status = "available" | "low" | "exhausted" | "unknown";

export function statusOf(left: number | null): Status {
  const level = levelOf(left);
  if (level === "ok") return "available";
  return level === "warn" || level === "critical" ? "low" : level;
}

/** The recommended account first, then what can be used, and then what comes back soonest. */
export function inOrder(accounts: AccountView[], best?: string): AccountView[] {
  const rest = accounts.filter(({ id }) => id !== best);
  return [
    ...accounts.filter(({ id }) => id === best),
    ...(["available", "low", "exhausted", "unknown"] as const).flatMap((status) => {
      const list = rest.filter(({ summary }) => statusOf(summary.left) === status);
      return status === "exhausted" ? list.sort(byReturn) : list;
    }),
  ];
}

/** The account that comes back first among the ones that are used up. */
export function nextBack(accounts: AccountView[], now: number): AccountView | undefined {
  return accounts
    .filter(
      ({ summary }) => statusOf(summary.left) === "exhausted" && (summary.resetsAt ?? 0) > now,
    )
    .sort(byReturn)[0];
}

/** Soonest first, and last the ones that nobody knows. */
export const byReturn = (a: AccountView, b: AccountView): number =>
  (a.summary.resetsAt ?? Infinity) - (b.summary.resetsAt ?? Infinity) || 0;

interface LimitColumn {
  kind: WindowName["kind"];
  /** The length that every limit of the column has, if it is the same. */
  minutes: number | undefined;
  of: (account: AccountView) => QuotaView[];
}

/** The kinds of limit that some account has, shortest first. */
export function limitColumns(accounts: AccountView[]): LimitColumn[] {
  return (["rolling", "weekly", "monthly", "other"] as const).flatMap((kind) => {
    const of = (account: AccountView) =>
      shownWindows(account).filter(({ name }) => name.kind === kind);
    const names = accounts.flatMap(of).map(({ name }) => name);
    if (names.length === 0) return [];
    const lengths = new Set(names.map((name) => (name.kind === "rolling" ? name.minutes : 0)));
    return [{ kind, minutes: lengths.size === 1 ? [...lengths][0] : undefined, of }];
  });
}
