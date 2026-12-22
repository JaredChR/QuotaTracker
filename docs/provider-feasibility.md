# Provider feasibility

Stage 1 deliverable. All sources were consulted on **2026-12-21** unless noted. Claims without a
verifiable source are marked `UNVERIFIED`. "Local spike" means a disposable script in `spikes/`
run on the owner's Windows 11 machine on the same date; its output is redacted.

## Source classes

`official` documented API/CLI · `local` read-only files of an official tool · `undocumented`
internal endpoint (forbidden in v1, ADR-0005) · `estimated` computed by the app · `manual` typed by
the user · `unavailable` no reliable source.

## Matrix

| Provider | Product | Metric | Unit | Class | Auth | Exact reset | Multi-account | Consumes quota? | Reliability | Security risk | ToS risk | Complexity | Verdict | Sources |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OpenCode | Go | 5-hour, weekly, monthly usage | percent used | `official` | API key | Yes (ISO 8601) | Yes, one key each | No change on second read | High | Low: revocable key | Low | S | **Viable** | O1 O2 |
| OpenAI | Codex / ChatGPT Plus | Usage per window; credits; plan | percent used | `official` (command labelled experimental) | Codex CLI login | Yes when present; nullable | Yes, one `CODEX_HOME` each (verified) | No change on second read | Medium | Medium: CLI holds the session | Low | M | **Viable** | A1-A6 |
| Anthropic | Claude Pro / Claude Code | 5-hour and 7-day usage | percent used | `official` | None in app | Yes (epoch s) | Per config dir | No (documented) | High while Claude Code is in use, otherwise stale | Low | Low | M | **Viable** | C1-C6 |
| GitHub | Copilot Student | Monthly allowance, used, remaining | AI credits (see note) | `official` (stability disputed) | Copilot CLI login | No; computed from the documented rule | Needs explicit isolation | No prompt sent; no change on second read | Medium | Medium | Low | M | **Viable with risk** | G1-G6 |
| Google | Antigravity | Weekly and 5-hour, per model group | fraction remaining | `official` | `agy` login | Yes, once the window has started | Not documented | No tokens reported (local spike) | Medium | Medium | Medium: ambiguous wording | L | **Viable with risk** | T1-T5 T8 |
| Google | Gemini web | 5-hour and weekly | percent | `manual` | n/a | Manual | n/a | No | n/a | None | None | S | **Manual only** | T6 |
| Google | Gemini CLI | n/a | n/a | `unavailable` | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | **Not viable**: consumer plans were cut off on 2026-06-18 | T7 |

Copilot note: the field names still say "requests", but the snapshot reports `tokenBasedBilling:
true` and an entitlement of 200. Treating the unit as AI credits is an inference to be compared
with the GitHub usage page.

## The ten questions

### OpenAI: ChatGPT Plus and Codex

1. **Quotas.** Five-hour and weekly windows; optional credits; possibly several buckets by limit id [A1][A2]. OpenAI publishes ranges, not fixed message counts [A3].
2. **Official mechanism.** `codex app-server`, JSON-RPC over stdio: `initialize`, `initialized`, `account/rateLimits/read` [A1]. The CLI labels `app-server` experimental (local help, 0.175.0).
3. **Authentication.** ChatGPT login performed by the CLI, browser or device code [A1][A4].
4. **Reset.** `resetsAt`, Unix seconds, nullable [A2].
5. **Local data.** Session files exist, but the app does not need them.
6. **Consumes quota?** Not documented. Two consecutive reads were identical on both accounts (local spike).
7. **Multi-account.** The keyring entry is `Codex Auth` / `cli|<sha256(CODEX_HOME)[..16]>`, so each home has its own entry; `auth.json` is deleted after a successful save [A5]. This is source code, not a documented contract. Local spike: two fresh homes both reported "signed out" while the default home existed, so they do not inherit its session. After signing in to a different account in each home, both were read at the same time and returned different usage. No `auth.json` was left in either.
8. **Shared quota.** The help centre says ChatGPT and Codex share one allowance "on Plus accounts with shared usage" [A6]. Whether each account has it is `UNVERIFIED`.
9. **Terms.** App-server is the documented interface for embedding Codex in other clients [A1]. Read again on 2026-12-22, its "Auth endpoints" section says that a local or open-source application that already uses app-server authentication "can continue using it", recommends moving to Sign in with ChatGPT, and says it "has never been permitted for commercial or hosted services". Argos is local, open source and not commercial, but new, so this is **ambiguous**. The owner accepted it with conditions on 2026-12-22 (ADR-0015). Sign in with ChatGPT does not replace it: its documentation describes AI requests paid with the plan, documents no way to read the remaining quota, and makes the app keep the tokens [A7]. No specific clause on quota polling was found.
10. **Stability.** Fields are nullable and windows may be absent. **Classify windows by `windowDurationMins` (300, 10080), never by `primary`/`secondary`.**

Local spike: a full read took 3.3-3.8 s (9 s on the very first run); a signed-out read returns error `-32600`.
Both accounts reported `planType: plus`, a 300-minute primary and a 10080-minute secondary window, and exact
resets. The exhausted account had `ordinaryUsageAllowed: false`; that field, not the percentage, says whether
the account can be used.

### OpenCode Go

1. **Quotas.** Five-hour (20% of the monthly allowance), weekly (50%, Monday 00:00 UTC), monthly (billing cycle). Models draw on one shared allowance at different rates [O1].
2. **Official mechanism.** `https://opencode.ai/inference/go/v1/usage` [O1]. The method is implied to be GET.
3. **Authentication.** Bearer API key, personal or service account [O1].
4. **Reset.** `resetsAt`, ISO 8601. Before the first use, `rolling` resets "five hours from now", so an unused window must not show a countdown [O1].
5. **Local data.** `opencode stats --json` gives local usage, not remaining quota. Not used.
6. **Consumes quota?** Not documented. Two consecutive reads were identical (local spike).
7. **Multi-account.** Each key belongs to one workspace [O2]; requests are stateless.
8. **Shared quota.** Any client using the same Go subscription draws on it.
9. **Terms.** Clients should identify themselves with their own user agent [O1]. No rate limit is published for this endpoint.
10. **Stability.** Documented. The provider warns that limits may change.

Errors: 401 for a missing or invalid key, 403 `EntitlementError` without a subscription [O1]. Local spike confirmed 401 in both cases, about 0.3-0.4 s, `cache-control: no-store`. With one real key, all three meters returned whole percentages and
exact resets, and two consecutive reads were identical. The second account was not tested yet.

### Anthropic: Claude Pro and Claude Code

1. **Quotas.** Five-hour and weekly windows [C1].
2. **Official mechanism.** Claude Code pipes JSON to the user's status line command; `rate_limits.five_hour` and `.seven_day` carry `used_percentage` and `resets_at` [C1].
3. **Authentication.** None in the app. Claude Code stays signed in on its own.
4. **Reset.** Exact, Unix seconds [C1].
5. **Local data.** Only what the bridge receives. The credentials file is never read.
6. **Consumes quota?** No: the status line runs locally [C1].
7. **Multi-account.** `CLAUDE_CONFIG_DIR` separates settings, history and credentials, and is documented for accounts side by side [C3][C6]. The status line payload has no account identity we rely on; the binding is the config directory.
8. **Shared quota.** Claude and Claude Code share the same limits; Pro has no separate per-model weekly limit [C4][C5]. They form one `QuotaPool`.
9. **Terms.** Third-party developers may not offer Claude.ai login or handle those credentials [C2]. Receiving status line data does neither.
10. **Stability.** Documented. Data appears only after the first response in a session, and each window may be absent [C1].

Limitation accepted by the owner: if only the web app is used, the value goes stale and is shown as stale.

Local spike: the bridge kept only the two windows from synthetic input, dropped paths and session IDs, and
rejected malformed or out-of-range data. A live Claude Code 2.1.353 session on Claude Pro then delivered both windows with
whole percentages and exact resets.

### GitHub: Copilot Student

1. **Quotas.** Monthly AI credits, automatic model selection only; completions are unlimited [G1][G2]. GitHub does not publish the Student amount.
2. **Official mechanism.** Copilot CLI in headless mode, `account.getQuota` [G3]. The REST billing endpoints return consumption without an allowance and target purchased plans [G5], so they are not used.
3. **Authentication.** Copilot CLI login; an OAuth or fine-grained token is also accepted [G4].
4. **Reset.** Documented rule: first day of the month, 00:00:00 UTC [G2]. **`resetDate` must be ignored:** the local spike returned the time of the read.
5. **Local data.** Not needed.
6. **Consumes quota?** No prompt is sent. Two consecutive reads were identical in the local spike.
7. **Multi-account.** `COPILOT_HOME` alone does **not** isolate accounts. In the local spike an empty home authenticated through `gh-cli`. The documented order falls back to stored credentials, then `gh` [G4]. Hiding `gh` from the child process (system-only `PATH`, empty `GH_CONFIG_DIR`) made the same kind of profile report "not authenticated", which is the behaviour we need. After signing in to one such profile (`authType: user`), a second fresh profile stayed signed out. Two signed-in Copilot accounts were not tested; only one is needed.
8. **Shared quota.** One allowance for the account across Copilot surfaces: `UNVERIFIED`.
9. **Terms.** The SDK and CLI are official interfaces. No clause on quota polling was found.
10. **Stability.** Billing changed from premium requests to AI credits on 2026-06-01 [G2]. Community reports say the CLI schema marks the call experimental [G6].

Local spike result: entitlement 200, used 200, remaining 0%.

### Google: Antigravity, Gemini web, Gemini CLI

1. **Quotas.** Antigravity: weekly and five-hour limits shared within two model groups [T1]. Windows vary by plan; the Student plan is not mentioned [T2]. Gemini web: five-hour and weekly limits [T6].
2. **Official mechanism.** `agy usage --json`, version 1.5.22 or later [T1]. Gemini web shows limits only in its settings page [T6].
3. **Authentication.** Google sign-in held by `agy` in the system keyring [T3]. API-key sign-in does not support the command [T1].
4. **Reset.** A third party shows ISO timestamps [T8]. The JSON schema is undocumented; its observed shape is below.
5. **Local data.** None used.
6. **Consumes quota?** Not documented. The command itself reports zero turns and zero tokens (local spike).
7. **Multi-account.** No config directory variable is documented [T3]. v1 supports one account.
8. **Shared quota.** Whether Antigravity and Gemini web share limits is `UNVERIFIED`; they are kept separate.
9. **Terms.** Using Antigravity OAuth tokens in third-party software is prohibited. Headless use and wrapping the unmodified CLI are permitted [T4][T5]. `agy usage` is not named: **ambiguous, leaning permitted.** The adapter is opt-in with a notice.
10. **Stability.** Terms and quota rules changed in November-December 2026.

Local spike: version 1.5.7 rejected `usage` and hung without a console. After the official update to
**1.6.1**, `agy usage --json` worked through plain pipes in 2.5 s, reporting zero turns and zero tokens.
Path: `command.data.groups[].buckets[]` with `id`, `window`, `remaining_fraction` (0-1) and
`reset_time` (ISO 8601). Only the `gemini-weekly` bucket was present, for Gemini Helium and Hydrogen.
There was no five-hour bucket and no Claude/GPT group. That matches the weekly-only description of the Free and AI Plus
plans rather than Pro [T2]; the account's plan is `UNVERIFIED`. With 100% remaining, `reset_time` moved
forward on every read (always read time + 7 days), so it is not a real countdown until the window starts.

## Decisions

| ID | Outcome |
|---|---|
| D1 | Official CLIs as subprocesses, isolated profile and login per account; no token access. Claude through the status line. Antigravity uses the existing `agy` session. |
| D2 | Undocumented endpoints are forbidden in v1. |
| D3 | No embedded webview login. |
| D4 | v1 scope as in `implementation-plan.md`. |
| D5 | Name "Argos", chosen by the owner on 2026-12-22 in place of the working name "Cupo". No trademark search was done. |
| D6 | Open source, `MIT OR Apache-2.0`, per-user NSIS installer, SignPath application after the first release. |

## Prior art

OpenTokenUsage and OpenQuota are MIT-licensed Tauri 2 apps that cover all five providers. Their READMEs
say they use sign-ins already stored on the PC, and neither documents two OpenCode Go accounts.
No code was copied. [P1][P2]

## Open questions, by impact

1. Which Google plan does the signed-in Antigravity account have? It shows a weekly Gemini limit only.
2. Does the second OpenCode Go account behave like the first?
3. Is the Copilot number equal to the AI credits shown by GitHub?
4. Do both Plus accounts have shared ChatGPT and Codex usage?

## Sources

- A1 https://learn.chatgpt.com/docs/app-server
- A2 https://raw.githubusercontent.com/openai/codex/main/codex-rs/app-server-protocol/schema/json/v2/GetAccountRateLimitsResponse.json (fields matched the schema generated by the installed 0.175.0)
- A3 https://learn.chatgpt.com/docs/pricing
- A4 https://learn.chatgpt.com/docs/auth
- A5 https://raw.githubusercontent.com/openai/codex/main/codex-rs/login/src/auth/storage.rs
- A6 https://help.openai.com/en/articles/11369540
- A7 https://developers.openai.com/siwc/token-sharing-open-source.md and its Codex app-server and preview limitations pages (read 2026-12-22)
- O1 https://opencode.ai/docs/go/
- O2 https://opencode.ai/docs/console/api/
- C1 https://code.claude.com/docs/en/statusline
- C2 https://code.claude.com/docs/en/legal-and-compliance
- C3 https://code.claude.com/docs/en/authentication
- C4 https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan
- C5 https://support.claude.com/en/articles/8325606-what-is-the-pro-plan
- C6 https://code.claude.com/docs/en/env-vars
- G1 https://docs.github.com/en/copilot/get-started/plans
- G2 https://docs.github.com/en/copilot/concepts/billing/usage-based-billing-for-individuals
- G3 https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing
- G4 https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate
- G5 https://docs.github.com/en/rest/billing/usage
- G7 https://github.com/github/copilot-sdk/blob/main/nodejs/src/client.ts (read 2026-12-22)
- G8 https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli (read 2026-12-22)
- G6 https://github.com/xpepper/copilot-powerline/issues/55 (third party)
- T1 https://antigravity.google/docs/cli/commands/usage/
- T2 https://antigravity.google/docs/plans
- T3 https://antigravity.google/docs/cli/reference/
- T4 https://antigravity.google/terms
- T5 https://antigravity.google/docs/faq/
- T6 https://support.google.com/gemini/answer/16275805
- T7 https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
- T8 https://ponymux.com/guides/antigravity-cli-usage-limits (third party)
- P1 https://github.com/PowerUserZ/OpenTokenUsage
- P2 https://github.com/deviffyy/OpenQuota
