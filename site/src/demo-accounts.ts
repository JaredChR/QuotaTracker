// The made-up accounts of the replica, and what the page says about each one.
import type { ResetName, Texts } from "./i18n";

export interface Limit {
  name: "hours" | "weekly" | "monthly";
  /** Percent. `null` is unknown, which is never drawn as 0 or 100. */
  left: number | null;
  reset?: ResetName;
  runsOut?: true;
}
export interface Account {
  name: string;
  provider: string;
  limits: Limit[];
  /** The same account before and after the first sync. Only one of them is in sight. */
  sync?: "before" | "after";
}

export const accountsOf = (t: Texts["demo"]): Account[] => [
  {
    name: "Claude Pro",
    provider: "Claude",
    limits: [
      { name: "hours", left: 68, reset: "soon" },
      { name: "weekly", left: 80, reset: "days2" },
    ],
  },
  {
    name: t.names.personal,
    provider: "Codex",
    limits: [
      { name: "hours", left: 90, reset: "soon" },
      { name: "weekly", left: 41, reset: "days3" },
    ],
  },
  {
    name: t.names.study,
    provider: "Codex",
    limits: [
      { name: "hours", left: 0, reset: "today" },
      { name: "weekly", left: 22, reset: "days5", runsOut: true },
    ],
  },
  {
    name: t.names.university,
    provider: "GitHub Copilot",
    limits: [{ name: "monthly", left: 64, reset: "days9" }],
  },
  {
    name: "Google",
    provider: "Antigravity",
    sync: "before",
    limits: [{ name: "weekly", left: null }],
  },
  {
    name: "Google",
    provider: "Antigravity",
    sync: "after",
    limits: [{ name: "weekly", left: 87, reset: "days5" }],
  },
  {
    name: t.names.main,
    provider: "OpenCode Go",
    limits: [
      { name: "hours", left: 74, reset: "soon" },
      { name: "weekly", left: 47, reset: "days3" },
      { name: "monthly", left: 8, reset: "days4" },
    ],
  },
];

/** The limit that stops the account first. */
export const tightest = (limits: Limit[]) =>
  limits.reduce((a, b) => ((b.left ?? 101) < (a.left ?? 101) ? b : a));

/** The two lines next to the small eye. */
export function readoutOf({ name, limits }: Account, t: Texts["demo"]) {
  const { left, reset } = tightest(limits);
  const amount = left === null ? t.unknown : left === 0 ? t.exhausted : `${left}% ${t.left}`;
  if (reset === undefined) return { left, amount, when: name };
  const [moment, wait] = t.resets[reset];
  const back = `${t.back} ${moment.charAt(0).toLowerCase()}${moment.slice(1)}`;
  return { left, amount, when: `${name} ${left === 0 ? back : `${t.resetsIn} ${wait}`}` };
}

/** How many of the eight parts of the eye are lit. */
export const litParts = (left: number | null) => Math.round(((left ?? 0) * 8) / 100);
