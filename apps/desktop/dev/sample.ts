import type { AccountView } from "../src/generated/AccountView";
import type { QuotaView } from "../src/generated/QuotaView";
import type { WindowName } from "../src/generated/WindowName";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Made-up accounts that cover every state. */
export function SAMPLE(now: number): { name: string; accounts: AccountView[] }[] {
  const hours: WindowName = { kind: "rolling", minutes: 300 };
  const quota = (
    name: WindowName,
    left: number | null,
    resetIn: number | null,
    more: Partial<QuotaView> = {},
  ): QuotaView => ({
    id: name.kind,
    name,
    left,
    // Half a minute more, so that the text does not change while someone looks at it.
    reset: resetIn === null ? null : { at: now + resetIn + MINUTE / 2, approximate: false },
    notStarted: false,
    group: null,
    ...more,
  });
  // The core does this in the real app; here it only has to look right.
  const summary = (windows: QuotaView[]): AccountView["summary"] => {
    const known = windows.filter((w) => w.left !== null);
    const tightest = known.sort((a, b) => (a.left ?? 0) - (b.left ?? 0))[0];
    return {
      left: tightest?.left ?? null,
      window: tightest?.id ?? null,
      resetsAt: tightest?.reset?.at ?? null,
      incomplete: known.length < windows.length,
    };
  };
  const account = (
    alias: string,
    age: number | null,
    windows: QuotaView[],
    more: Partial<AccountView> = {},
  ): AccountView => ({
    id: alias.toLowerCase().replaceAll(" ", "-"),
    provider: "opencode-go",
    alias,
    manual: false,
    paused: false,
    windows,
    summary: summary(windows),
    error: null,
    nextSyncAt: null,
    freshness: age === null ? "never" : "fresh",
    observedAt: age === null ? null : now - age,
    source: "official",
    ...more,
  });
  return [
    {
      name: "OpenAI",
      accounts: [
        account("Personal", 4 * MINUTE, [
          quota(hours, 68, 2 * HOUR + 14 * MINUTE),
          quota({ kind: "weekly" }, 41, 3 * DAY),
        ]),
        account("Study", 4 * MINUTE, [
          quota(hours, 0, 38 * MINUTE),
          quota({ kind: "weekly" }, 22, 5 * DAY),
        ]),
      ],
    },
    {
      name: "OpenCode Go",
      accounts: [
        account("Main", 10_000, [
          quota(hours, 100, null, { notStarted: true }),
          quota({ kind: "weekly" }, 74, DAY + 5 * HOUR),
          quota({ kind: "monthly" }, 0.4, 19 * DAY),
        ]),
        account("Second", 2 * MINUTE, [
          quota(hours, 18, HOUR + 5 * MINUTE),
          quota({ kind: "weekly" }, 47, 6 * DAY),
          quota({ kind: "monthly" }, 8, 4 * DAY),
        ]),
      ],
    },
    {
      name: "Anthropic",
      accounts: [
        account(
          "Claude Pro",
          3 * HOUR,
          [quota(hours, 55, 50 * MINUTE), quota({ kind: "weekly" }, 80, 2 * DAY)],
          { freshness: "stale", error: "offline" },
        ),
        account("After a reset", 6 * HOUR, [quota(hours, null, -MINUTE)], { freshness: "expired" }),
      ],
    },
    {
      name: "Google",
      accounts: [
        account("Antigravity", null, [
          quota({ kind: "weekly" }, null, null, { group: "Gemini Models" }),
        ]),
        account(
          "Gemini web, an account with a very long name to see how it wraps",
          DAY,
          [
            quota({ kind: "weekly" }, 60, 4 * DAY, {
              reset: { at: now + 4 * DAY + MINUTE, approximate: true },
            }),
          ],
          { source: "manual", manual: true, provider: "gemini-web" },
        ),
      ],
    },
  ];
}
