# Provider integrations

Evidence and URLs: `provider-feasibility.md`. This document fixes the behaviour of each adapter.

## Common rules

- Unknown fields are ignored; missing optional fields become `Unknown`; a missing required field or
  wrong type is `UnexpectedFormat`.
- Raw responses are never stored or logged.
- Every adapter ships redacted fixtures: success, missing window, exhausted, auth expired, malformed.

## OpenCode Go (`opencode-go`)

| Item | Value |
|---|---|
| Transport | HTTPS `GET https://opencode.ai/inference/go/v1/usage`; redirects disabled |
| Allowed hosts | `opencode.ai` |
| Auth | Bearer API key from the OS store |
| Headers | `User-Agent: argos/<version>` |
| Timeouts | connect 5 s, total 15 s |
| Mapping | `rolling` → `Rolling{300}`, `weekly` → `Weekly`, `monthly` → `Monthly`; `percent` → used |
| Reset | Exact. If `rolling.percent == 0`, reset is `Unknown(WindowNotStarted)` |
| Status | `ok` or `rate-limited`. The second means that the limit is used up, so it is stored as 100% used |
| Missing data | A missing window or `resetsAt` is `Unknown`; no window at all, or any other `status`, is `UnexpectedFormat` |
| Errors | 401 → `AuthExpired`; 403 → `NotEntitled`; 429 → `RateLimited`; 5xx → `Upstream`; other codes and redirects → `UnexpectedFormat` |
| Not documented | 429, `Retry-After`, 5xx and the body of 401. The rows above are our reading of the HTTP standard |

Connect: explain where to create a key → native Windows prompt → validate → store. The user is
advised to create a key only for this app so it can be revoked on its own.

`percent: 0` can also mean "less than 1%"; the UI shows "0% used", which is what was reported.

## Codex (`openai-codex`)

| Item | Value |
|---|---|
| Transport | `codex app-server`, JSONL over stdio |
| Profile | `<data>/profiles/<account>/codex`, passed as `CODEX_HOME` |
| Config | `cli_auth_credentials_store = "keyring"`, written before login |
| Sequence | `initialize` → `initialized` → `account/rateLimits/read` → close |
| Mapping | The `codex` entry of `rateLimitsByLimitId`, otherwise `rateLimits`; key = `codex/` + `windowDurationMins` |
| Unit | `usedPercent` → percent used |
| Reset | `resetsAt` seconds → exact; null → unknown; nothing used and a whole window ahead → not started |

- Never use slot names to classify windows. An unknown duration becomes `Other`.
- Other entries of `rateLimitsByLimitId` belong to single models. They are not shown, because they do not say how much
  is left in general.
- `account/read` is not used to know whether the session is valid: without a connection, 0.175.0 answers that there is no
  account (seen on 2026-12-22). `account/rateLimits/read` gives a different error for each case.
- Error texts seen with 0.175.0: "authentication required" → `AuthExpired`; "error sending request" → `Offline`. The
  meaning of "401 Unauthorized" and "429 Too Many Requests" inside a text is `UNVERIFIED`.
- Refuse to continue if `auth.json` exists in the profile.
- Login: `account/login/start` with type `chatgpt`. The address is opened only if its host is `auth.openai.com` (seen) or
  `chatgpt.com` (documented). The callback uses port 1455 of this computer, so two sign-ins cannot run at once.
- `ordinaryUsageAllowed` decides whether the account can be used: `false` means that its fullest window is used up even if
  it is below 100%; null means unknown, and percentages are used.
- The user identifier, or the address without one, is used only to recognise the account, as a salted hash.
- Pooling with ChatGPT is not implemented. ChatGPT is not a separate account in the app, so nothing is counted twice.
- `account/rateLimitResetCredit/consume` must never be called.
- Terms and conditions of use: ADR-0015.

## Copilot (`github-copilot`)

| Item | Value |
|---|---|
| Transport | `copilot --headless --no-auto-update --stdio`, JSON-RPC with `Content-Length` framing, as the official SDK does [G7] |
| Program | The one that `winget` installs. The npm one is a script and is not used |
| Profile | `COPILOT_HOME=<data>/profiles/<account>/copilot` |
| Isolation | System-only `PATH`, empty `GH_CONFIG_DIR`, no `*_TOKEN` variables |
| Sequence | `auth.getStatus` → `account.getQuota` → close |
| Mapping | `premium_interactions`: `entitlementRequests` → limit, `usedRequests` → used |
| Unit | Credits when `tokenBasedBilling` is true, otherwise requests |
| Reset | Computed: next first of month 00:00 UTC, precision `Exact` |
| Observed at | `resetDate`, never later than now; see below |

- `resetDate` is not the reset. With 1.0.103 it is the time when the CLI asked GitHub, and the CLI repeats that answer
  for 46 to 85 minutes, also without a connection (measured once on 2026-12-22). A value is old after 90 minutes. It is therefore used as the age of the value. If GitHub
  changes it into a real reset, it will be in the future and the answer will count as new.
- Any `authType` other than `user` is an isolation failure and aborts the sync.
- An account without a monthly limit (`isUnlimitedEntitlement`, or no snapshot) gives `NotEntitled`: there is no
  percentage to show.
- Login: `copilot login --device-code`. The app opens the constant address `https://github.com/login/device` and shows the
  code, after checking the format of both. The user authorises on GitHub.
- The CLI keeps one credential for each GitHub user in Windows Credential Manager, shared with the normal Copilot CLI of
  that user. The app never calls `account.logout`. Deleting an account removes only its profile, and the UI says so.
- If Windows cannot keep the credential, the CLI can write it in `config.json` [G8]. The adapter looks only for the
  known prefixes of GitHub tokens in the file of its own profile; if one is there, it refuses, and after a login it also
  deletes the profile.

## Antigravity (`google-antigravity`)

| Item | Value |
|---|---|
| Transport | `agy usage --json` over pipes, stdin closed |
| Program | `%LOCALAPPDATA%\agy\bin\agy.exe` |
| Minimum version | 1.6.1 (tested), checked with `agy --version` once per executable change. A timeout of 15 s here means `CliOutdated`: 1.5.7 hangs |
| Profile | The user's existing `agy` session; one account |
| Mapping | `command.data.groups[].buckets[]`: key = `id`, scope = group name, `window` → kind, `remaining_fraction` × 100 → remaining |
| Errors | "dial tcp" or "no such host" in the error output → `Offline` (seen on 2026-12-22); any other failure → `Upstream` |
| Consent | Opt-in. "How it works" says that only the official CLI is run, and the user guides explain the terms |

The adapter must not fall back to `agy -p`: an old version could treat it as a prompt and spend quota.
Reset: `reset_time`, exact. If `remaining_fraction` is 1, reset is `Unknown(WindowNotStarted)`, because the
value slides forward on each read. Groups and buckets are read dynamically and never assumed: the
tested account had only `gemini-weekly`. Require `status == "SUCCESS"` and `command.name == "usage"`.
The name of the five-hour window and the text without a session are `UNVERIFIED`; the first becomes `Other` and the
second `Upstream`. Deleting the account does not touch the `agy` session.

## Claude (`anthropic-claude`)

| Item | Value |
|---|---|
| Transport | CLI: `claude -p /usage --output-format stream-json --verbose` and the arguments that turn everything else off |
| Executable | `%USERPROFILE%\.local\bin\claude.exe`, version ≥ 2.1.354. Installations with npm or WinGet are not found |
| Session | The existing one of Claude Code, also when `CLAUDE_CONFIG_DIR` moves it. The app never signs in or out |
| Mapping | `usage_report.rate_limits.limits[]`: `session` → `Rolling{300}`, `weekly_all` → `Weekly`; `percent` → used |
| Reset | `resets_at`, exact |
| Consent | The user guides explain the terms (ADR-0019) |

The report is documented and experimental; that the CLI prints it was seen with 2.1.354 (ADR-0019). The text of the same
answer says "of 5h" for `session`. A reset further away than the length of its limit is an error. Any other kind of
limit keeps the name of its model, or its own name, and is `Weekly` only if its `group` is `weekly`.

| Answer | Result |
|---|---|
| `/usage` exits unsuccessfully or its `result` reports an error | `Upstream` |
| A report without a complete `result` | `UnexpectedFormat` |
| No `usage_report`, and `claude auth status --json` says `loggedIn: false` | `AuthExpired` |
| No `usage_report`, with a session | `NotEntitled`, for example an API key |
| `rate_limits` or `limits` is null | `Upstream`. Seen without a connection |
| `limits` is empty | `NotEntitled` |

Argos sets `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` for `/usage` only (ADR-0019).
It accepts a report from an `assistant` message only when a subsequent `result` has
`subtype: "success"` and `is_error: false` and the process exits with code zero.
Without a connection the text of the answer still has old percentages. The app never reads that text.
`--safe-mode`, `disableAllHooks` and `--no-session-persistence` keep the hooks of the user from running and leave no
session behind; this was checked with a separate configuration directory.

Versions before 0.1.0 changed the status line of Claude Code. The first start restores it, only if it is still ours, and
tries again at the next start if the file cannot be read. Uninstalling does the same.

## Manual (`manual`)

The user enters the percent left of the 5-hour, weekly or monthly limit, plus an optional reset time. A reset must be
in the future and no further away than the length of its limit. It is shown as approximate. The value is stale after
24 h or after the length of its limit, whichever comes first, and unknown once its reset passes.

Two provider names use it: `gemini-web`, with the limits that Gemini shows (5 hours and week), and `manual` for any
other product.

## Adding a provider

1. Record the evidence in `provider-feasibility.md`.
2. Add a module in `providers` with descriptor and capabilities.
3. Add redacted fixtures and contract tests.
4. Register it. No change in `core-domain`, `app-core` or `storage` should be needed; if one is,
   write an ADR.
5. Add its logo to `ProviderLogo.tsx` when its licence allows it, en/es strings, and update this document.

## Detecting breakage

`UnexpectedFormat` stores only the fingerprint and CLI version, marks the provider as degraded in
the UI and offers a pre-filled issue text for the user to review and send.
