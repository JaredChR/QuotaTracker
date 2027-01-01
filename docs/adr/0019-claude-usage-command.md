# ADR-0019: Claude usage through `/usage`

Status: accepted by the owner · 2026-12-23 · replaces ADR-0004

**Context.** The status line gave no value to a user who does not work with Claude Code in a terminal, and the app had to
edit the settings of another program. Claude Code answers `claude -p /usage --output-format stream-json` with a
`usage_report`. The report is documented as experimental for the Agent SDK
(<https://code.claude.com/docs/en/agent-sdk/typescript>, read on 2026-12-23). That the CLI prints it is not documented; it
was seen with 2.1.354. The answer had 0 turns, 0 tokens and no cost.

**Decision.** Run that command every 15 minutes, as for the other CLIs, and when the user asks. The user is signed in
to Claude Code already. The app never offers a login, never reads the credentials and never uses the text of the
answer. The hooks, plugins, tools and MCP servers of the user do not run, and no session is saved. The app no longer
touches the settings of Claude Code; on its first start it puts back the status line that the user had.

**Terms.** Read on 2026-12-23. They do not settle this case, and the owner accepted the risk.
- The Consumer Terms restrict access "through automated or non-human means"
  (<https://www.anthropic.com/legal/consumer-terms>, section 3), except with an API key or where Anthropic permits it. No page
  that was read permits or forbids this command.
- The legal page of Claude Code forbids third parties to offer a Claude.ai login or to handle its credentials
  (<https://code.claude.com/docs/en/legal-and-compliance>). This does neither. It also says that a user may sign in to the
  unmodified program.
- Other apps do more. CodexBar runs the same command in the background and keeps each answer for up to 15 minutes
  (<https://github.com/steipete/CodexBar/blob/main/docs/claude.md>). OpenTokenUsage and OpenQuota use the stored session.
  What others do is not a permission.

The app explains this before the account is added, and the account can be paused.

**Consequences.** Values are recent however Claude is used. The format can change without notice: the app then shows
an error and never a guess. Anthropic says that `--bare`, which ignores the session of a subscription, will become the
default of `-p` (<https://code.claude.com/docs/en/headless>); this will need a change. Read the terms again before each release.

**Update (2026-12-26).** The owner removed the notice about the terms from the add account dialog. The user guides have it.

**Update (2027-01-01).** For `/usage` only, set
[`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`](https://code.claude.com/docs/en/env-vars.md).
It disables background requests including telemetry and feature flags. We ruled out
[`--bare`](https://code.claude.com/docs/en/headless.md) because it ignores the subscription login.
Keep the exit-code check alongside the structured report and the
[result message](https://code.claude.com/docs/en/agent-sdk/agent-loop.md#handle-the-result).
Returning on the report alone could accept a failed command. Sources checked 2027-01-01.

In two manual observations with Claude Code 2.1.354, the time from the success result to process exit
was 609 ms with the original settings and 43 ms with nonessential traffic disabled. The report itself
took 4.64 s and 4.71 s respectively. One observation per setting cannot establish a typical speedup.
