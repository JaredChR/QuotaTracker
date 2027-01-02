import { en } from "./en";
import { es } from "./es";

export type Lang = "es" | "en";

const REPO = "https://github.com/JaredChR/QuotaTracker";
/** Published versions, newest first. The buttons download the first one, so add it only after publishing. */
export const RELEASES = [
  { version: "0.2.0", date: "2027-01-01" },
  { version: "0.1.2", date: "2027-01-01" },
  { version: "0.1.1", date: "2026-12-27" },
  { version: "0.1.0", date: "2026-12-26" },
] as const;
export const VERSION = RELEASES[0].version;
export const notesOf = (version: string) => `${REPO}/releases/tag/v${version}`;
export const LINKS = {
  repo: REPO,
  releases: `${REPO}/releases`,
  issues: `${REPO}/issues`,
  download: `${REPO}/releases/download/v${VERSION}/Argos_${VERSION}_x64-setup.exe`,
  threats: `${REPO}/blob/main/docs/threat-model.md`,
};

export interface Texts {
  source: string;
  title: string;
  description: string;
  skip: string;
  nav: { label: string; demo: string; providers: string; privacy: string; changes: string; other: string; otherLabel: string };
  download: string;
  hero: { try: string; preview: string; lines: string[]; body: string; terms: string };
  app: { title: string; body: string; note: string };
  demo: {
    label: string;
    quotas: string;
    settings: string;
    sync: string;
    /** With `{done}` and `{total}`. */
    syncing: string;
    synced: string;
    columns: { account: string; limit: string; left: string; resets: string };
    left: string;
    exhausted: string;
    unknown: string;
    never: string;
    ago: string;
    now: string;
    /** What follows the name of an account that has something left, and of one that has nothing. */
    resetsIn: string;
    back: string;
    close: string;
    theme: string;
    themes: { auto: string; light: string; dark: string };
    names: { personal: string; study: string; university: string; main: string };
    short: { hours: string; weekly: string; monthly: string };
    long: { hours: string; weekly: string; monthly: string };
    /** The moments of the made-up resets, as "when" and "in how long". */
    resets: Record<ResetName, [when: string, wait: string]>;
    runsOut: [strong: string, rest: string];
  };
  providers: {
    title: string;
    body: string;
    columns: { provider: string; hours: string; weekly: string; monthly: string };
    yes: string;
    no: string;
    /** Whether Argos reads the limit of 5 hours, of the week and of the month, or a sentence when it varies. */
    rows: { name: string; how: string; reads: [boolean, boolean, boolean] | string }[];
    guide: [text: string, link: string, href: string];
  };
  privacy: {
    title: string;
    sees: { title: string; items: string[] };
    blind: { title: string; items: string[] };
    body: string[];
    link: string;
  };
  changes: {
    title: string;
    body: string;
    columns: { version: string; better: string; fixed: string };
    current: string;
    /** With `{version}`. */
    notes: string;
    all: string;
    /** What each version brings. The first one fixed nothing, so its list takes both columns. */
    list: Record<(typeof RELEASES)[number]["version"], { better: string[]; fixed?: string[] }>;
  };
  /** `body` goes with `{version}`. */
  end: { title: string; body: string; warning: string; guide: [link: string, href: string] };
  footer: {
    label: string;
    guide: [text: string, href: string];
    releases: string;
    issues: string;
    legal: string;
    license: string;
  };
}

export type ResetName = "soon" | "today" | "days2" | "days3" | "days5" | "days9" | "days4";

export const TEXTS: Record<Lang, Texts> = { es, en };
