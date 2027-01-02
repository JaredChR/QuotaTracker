import type { Texts } from ".";

export const en: Texts = {
  source: "View the code",
  title: "Argos: how much is left in each AI subscription",
  description:
    "Argos is a free Windows app that shows how much is left in each of your AI subscriptions and when each limit resets.",
  skip: "Skip to content",
  nav: {
    demo: "Demo",
    label: "Main",
    providers: "Providers",
    privacy: "Privacy",
    changes: "What’s new",
    other: "ES",
    otherLabel: "Leer esta página en español",
  },
  download: "Download for Windows",
  hero: {
    lines: ["Your AI quotas,", "at a glance."],
    body: "Argos shows what you have left in Claude, Codex, Copilot and other subscriptions, and when each limit resets, all in one window.",
    try: "Try the demo",
    terms: "Free and open source. No built-in telemetry.",
    preview: "Preview the sample account for",
  },
  app: {
    title: "Try it right here",
    body: "Each account shows the limit with the least left. Choose one to see the rest.",
    note: "The data is made up and the syncing is simulated.",
  },
  demo: {
    label: "Interactive replica of Argos",
    quotas: "Quotas",
    settings: "Settings",
    sync: "Sync all",
    syncing: "Updating, {done} of {total} done",
    synced: "Accounts updated",
    columns: { account: "Account", limit: "Limit", left: "Available", resets: "Resets" },
    left: "left",
    exhausted: "Used up",
    unknown: "Unknown",
    never: "Not synced yet",
    ago: "4 min ago",
    now: "Just now",
    resetsIn: "resets",
    back: "is back",
    close: "Close account",
    theme: "Theme",
    themes: { auto: "System", light: "Light", dark: "Dark" },
    names: { personal: "Personal", study: "Study", university: "University", main: "Main" },
    short: { hours: "5 hours", weekly: "Weekly", monthly: "Monthly" },
    long: { hours: "5 hr limit", weekly: "Weekly limit", monthly: "Monthly limit" },
    resets: {
      soon: ["Today 8:05 PM", "in 2 hr 14 min"],
      today: ["Today 6:30 PM", "in 38 min"],
      days2: ["Friday 9:00 AM", "in 2 days"],
      days3: ["Saturday 11:20 AM", "in 3 days"],
      days4: ["Sunday 4:45 PM", "in 4 days"],
      days5: ["Monday 7:35 PM", "in 5 days"],
      days9: ["The 1st, 2:00 AM", "in 9 days"],
    },
    runsOut: ["It wouldn’t last.", "It would run out between 1:30 and 7:30 AM tomorrow."],
  },
  providers: {
    title: "Providers and limits",
    body: "Argos checks each provider’s official sources. If yours isn’t listed, you can type its limits yourself.",
    columns: { provider: "Provider", hours: "5 hours", weekly: "Week", monthly: "Month" },
    yes: "Yes",
    no: "No",
    rows: [
      { name: "Claude", how: "Claude Code’s /usage command", reads: [true, true, false] },
      { name: "Codex", how: "Official CLI, multiple accounts", reads: [true, true, false] },
      { name: "GitHub Copilot", how: "Official CLI, multiple accounts", reads: [false, false, true] },
      { name: "Antigravity", how: "Official agy CLI", reads: "One limit per group of models" },
      {
        name: "OpenCode Go",
        how: "Official API with your key, multiple accounts",
        reads: [true, true, true],
      },
      { name: "Gemini web and others", how: "You type them", reads: "The limits of your plan" },
    ],
    guide: [
      "Each provider has its own terms for this access.",
      "Read them in the guide before you connect",
      "https://github.com/JaredChR/QuotaTracker/blob/main/docs/user-guide.md#add-your-accounts",
    ],
  },
  privacy: {
    title: "Your history stays on your PC",
    sees: {
      title: "What Argos sees",
      items: ["How much is left of each limit", "When it resets", "How old each value is"],
    },
    blind: {
      title: "What Argos doesn’t see",
      items: ["Your passwords", "The official tools’ tokens", "Your browser’s cookies"],
    },
    body: [
      "You choose which account to use. Argos never switches accounts for you or sends prompts.",
      "The keys you add are kept in Windows Credential Manager.",
      "If you enable experimental phone access, the browser you approve reads quotas from your PC over Tailscale. You choose whether to share account and model names.",
      "Argos has no central server or telemetry of its own. The official tools connect to their providers and may have their own telemetry.",
    ],
    link: "Read the threat model",
  },
  changes: {
    title: "What’s new",
    body: "The highlights of each version. If you already use Argos, update it from Settings and keep your accounts.",
    columns: { version: "Version", better: "Improvements", fixed: "Fixes" },
    current: "Current",
    notes: "Release notes for version {version}",
    all: "See every version on GitHub",
    list: {
      "0.2.0": {
        better: [
          "Experimental phone access: read your quotas in a browser over Tailscale while your PC is awake.",
          "You approve the phone in Settings and choose whether to share account and model names.",
        ],
      },
      "0.1.2": {
        better: [
          "Argos alerts you as soon as it detects that your quota has crossed the threshold you chose.",
        ],
        fixed: [
          "Fixed a delay when syncing several Codex or Copilot accounts.",
        ],
      },
      "0.1.1": {
        better: [
          "Selecting a Windows notification about an account opens that account.",
          "When the internet comes back, Argos notices within 15 minutes.",
          "The estimate waits until it has enough recent data.",
        ],
        fixed: [
          "A new version is still offered after a restart.",
          "History correctly counts each day’s highest use and the times a limit runs out.",
          "The windows fit small screens and high scaling.",
        ],
      },
      "0.1.0": {
        better: [
          "First version, with Claude, Codex, GitHub Copilot, Antigravity, OpenCode Go and accounts you fill in yourself.",
          "A tray panel, notifications with quiet hours, and history with your peak hours.",
          "Signed updates that only install when you ask.",
        ],
      },
    },
  },
  end: {
    title: "Argos for Windows",
    body: "Version {version} for 64-bit Windows (x64). It downloads from GitHub and doesn’t need administrator rights.",
    warning:
      "Windows may warn you about an unknown publisher, because the installer has no paid certificate.",
    guide: [
      "How to check the installer",
      "https://github.com/JaredChR/QuotaTracker/blob/main/docs/user-guide.md#install",
    ],
  },
  footer: {
    label: "Links",
    guide: ["User guide", "https://github.com/JaredChR/QuotaTracker/blob/main/docs/user-guide.md"],
    releases: "Versions",
    issues: "Report a problem",
    legal: "Argos is not affiliated with or endorsed by any of the providers. Trademarks belong to their owners.",
    license: "MIT or Apache 2.0 license",
  },
};
