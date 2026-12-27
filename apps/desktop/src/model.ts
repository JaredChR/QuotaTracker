import type { AccountView } from "./generated/AccountView";
import type { ManualLimit } from "./generated/ManualLimit";
import type { QuotaView } from "./generated/QuotaView";
import type { SyncProblem } from "./generated/SyncProblem";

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

/** Limits to type for a manual provider. */
export const limitsOf = (provider: string): ManualLimit[] =>
  provider === "gemini-web" ? ["five_hours", "weekly"] : ["five_hours", "weekly", "monthly"];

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

/** What a filter has when it lets everything through. */
export const ALL = "all";

/** Limits of one length are one kind, whatever the provider. `undefined` for the ones with a name of their own. */
export function kindOf({ name }: QuotaView): string | undefined {
  if (name.kind === "rolling") return String(name.minutes);
  return name.kind === "other" ? undefined : name.kind;
}

/** The one with least left. An unknown one decides only when there is no other. */
const tightest = (windows: QuotaView[]) =>
  windows.reduce<QuotaView | undefined>(
    (best, quota) =>
      best === undefined || (quota.left ?? Infinity) < (best.left ?? Infinity) ? quota : best,
    undefined,
  );

/**
 * What a row shows: the limit that stops the account first, or the one of a kind. As in the core, the best group of
 * models decides, because the account still works with it.
 */
export function shownLimit(
  account: AccountView,
  kind: string,
): { quota: QuotaView | undefined; left: number | null; incomplete: boolean } {
  const { summary } = account;
  if (kind === ALL)
    return { quota: decidingWindow(account), left: summary.left, incomplete: summary.incomplete };
  const own = account.windows.filter((quota) => kindOf(quota) === kind);
  const groups = [...new Set(own.map(({ group }) => group))].filter((group) => group !== null);
  const decides =
    groups.length === 0
      ? tightest(own)
      : groups
          .map((name) => tightest(own.filter(({ group }) => group === null || group === name)))
          .reduce((best, quota) => ((quota?.left ?? -1) > (best?.left ?? -1) ? quota : best));
  const quota = shownWindows(account).find(({ id }) => id === decides?.id);
  return { quota, left: quota?.left ?? null, incomplete: false };
}

export interface Filters {
  limit: string;
  provider: string;
  status: string;
}
export const NO_FILTERS: Filters = { limit: ALL, provider: ALL, status: ALL };

/** Keep deliberate empty results, but never keep a choice that has disappeared. */
export function availableFilters(accounts: AccountView[], filters: Filters): Filters {
  if (accounts.length < 2) return NO_FILTERS;
  const { limit, provider } = filters;
  const missingLimit =
    limit !== ALL && !accounts.some((a) => a.windows.some((q) => kindOf(q) === limit));
  const missingProvider =
    provider !== ALL && !accounts.some((a) => (providerName(a.provider) ?? "") === provider);
  if (!missingLimit && !missingProvider) return filters;
  return {
    ...filters,
    limit: missingLimit ? ALL : limit,
    provider: missingProvider ? ALL : provider,
  };
}

export function matches(account: AccountView, { limit, provider, status }: Filters): boolean {
  const { quota, left } = shownLimit(account, limit);
  return (
    (limit === ALL || quota !== undefined) &&
    (provider === ALL || (providerName(account.provider) ?? "") === provider) &&
    (status === ALL || statusOf(left) === status)
  );
}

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

/** Always the same place for each account, so that a sync never moves a row. */
export function byProvider(accounts: AccountView[]): AccountView[] {
  const place = ({ provider }: AccountView) => {
    const index = PROVIDERS.indexOf(provider);
    return index < 0 ? PROVIDERS.length : index;
  };
  return [...accounts].sort(
    (a, b) => place(a) - place(b) || a.alias.localeCompare(b.alias) || (a.id < b.id ? -1 : 1),
  );
}
