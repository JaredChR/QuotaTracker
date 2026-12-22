import type { AccountView } from "./generated/AccountView";

export type Level = "ok" | "warn" | "critical" | "exhausted" | "unknown";

export function levelOf(left: number | null): Level {
  if (left === null) return "unknown";
  if (left <= 0) return "exhausted";
  if (left <= 10) return "critical";
  if (left <= 25) return "warn";
  return "ok";
}

/** Names of products, which are not translated. The last one is any other provider. */
const PROVIDER_NAMES: Record<string, string> = {
  "openai-codex": "Codex",
  "opencode-go": "OpenCode Go",
  "gemini-web": "Gemini",
};

/** `undefined` for the accounts of a provider without its own entry. */
export const providerName = (provider: string): string | undefined => PROVIDER_NAMES[provider];

/** Accounts that sign in with the browser. The others with automatic data use a key. */
export const usesBrowser = (provider: string): boolean => provider === "openai-codex";

/** Accounts by provider, in the order in which the core sorted them. */
export function byProvider(accounts: AccountView[]): [string, AccountView[]][] {
  const groups = new Map<string, AccountView[]>();
  for (const account of accounts) {
    const group = groups.get(account.provider);
    if (group) group.push(account);
    else groups.set(account.provider, [account]);
  }
  return [...groups];
}

/** The best account of each provider that can be used now. Providers are never compared. */
export function usableNow(accounts: AccountView[]): AccountView[] {
  return byProvider(accounts).flatMap(([, [best]]) =>
    best !== undefined && !best.paused && (best.summary.left ?? 0) > 0 ? [best] : [],
  );
}

/** The next reset of each account that has used something, soonest first. */
export function nextResets(
  accounts: AccountView[],
  now: number,
): { account: AccountView; at: number }[] {
  return accounts
    .flatMap((account) => {
      const times = account.windows.flatMap(({ left, reset }) =>
        left !== null && left < 100 && reset !== null && reset.at > now ? [reset.at] : [],
      );
      return times.length > 0 ? [{ account, at: Math.min(...times) }] : [];
    })
    .sort((a, b) => a.at - b.at);
}
