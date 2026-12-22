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
| Headers | `User-Agent: cupo/<version>` |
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
| Transport | `copilot --headless --no-auto-update`, JSON-RPC with `Content-Length` framing on `127.0.0.1` |
| Profile | `COPILOT_HOME=<data>/profiles/<account>/copilot` |
| Isolation | System-only `PATH`, empty `GH_CONFIG_DIR`, no `*_TOKEN` variables |
| Sequence | `auth.getStatus` → `account.getQuota` → close |
| Mapping | `premium_interactions`: `entitlementRequests` → limit, `usedRequests` → used |
| Unit | Credits when `tokenBasedBilling` is true, otherwise requests |
| Reset | Computed: next first of month 00:00 UTC, precision `Exact`, labelled "GitHub rule" |

- `resetDate` is ignored: it returns the time of the read.
- `authType` equal to `gh-cli` is an isolation failure and aborts the sync.
- Snapshots with `isUnlimitedEntitlement` are shown as "unlimited" without a bar.
- The loopback port is open to other local processes while the CLI runs. Residual risk R4.
- Login runs `copilot login` with the same profile in a visible console controlled by the user.

## Antigravity (`google-antigravity`)

| Item | Value |
|---|---|
| Transport | `agy usage --json` over pipes, stdin closed |
| Minimum version | 1.6.1 (tested), checked with `agy --version` once per executable change. A timeout here means `CliOutdated`: 1.5.7 hangs |
| Profile | The user's existing `agy` session; one account |
| Mapping | `command.data.groups[].buckets[]`: key = `id`, scope = group name, `window` → kind, `remaining_fraction` × 100 → remaining |
| Consent | Opt-in, explains the terms and that only the official CLI is run |

The adapter must not fall back to `agy -p`: an old version could treat it as a prompt and spend quota.
Reset: `reset_time`, exact. If `remaining_fraction` is 1, reset is `Unknown(WindowNotStarted)`, because the
value slides forward on each read. Groups and buckets are read dynamically and never assumed: the
tested account had only `gemini-weekly`. Require `status == "SUCCESS"` and `command.name == "usage"`.
Fixture: `spikes/fixtures/antigravity-usage-1.6.1.json`.

## Claude (`anthropic-claude`)

| Item | Value |
|---|---|
| Transport | `statusLine` command → `statusline-bridge` → atomic drop file |
| Drop file | `<data>/bridge/<binding-id>.json`: schema version, two windows, observed time |
| Mapping | `five_hour` → `Rolling{300}`, `seven_day` → `Weekly`; `used_percentage` → used |
| Freshness | Stale after 30 min without an event |

Bridge rules: read at most 256 KiB from stdin; keep only `rate_limits`; write to a temporary file and
rename; finish in under 50 ms; always exit 0; no network. If a previous status line command existed,
run it with the same stdin and pass its output through.

Setup: show the exact change to `settings.json`, ask, back up, write, and verify. Removal restores the
previous value only if the current value is still ours; otherwise it leaves the file and tells the user.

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
5. Add en/es strings and update this document.

## Detecting breakage

`UnexpectedFormat` stores only the fingerprint and CLI version, marks the provider as degraded in
the UI and offers a pre-filled issue text for the user to review and send.
