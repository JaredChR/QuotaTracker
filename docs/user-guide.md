# User guide

[Español](guia-de-uso.md)

Argos shows how much is left in each of your AI subscriptions and when each limit starts again. It only observes: it never
switches accounts and never sends a prompt.

## Install

Run the installer. It needs no administrator rights. The first versions have no publisher signature, so Windows
SmartScreen can warn you. Download it only from the releases of the project, and compare its SHA-256 with the published
one if you have doubts.

## Add your accounts

Press Ctrl+N and choose the provider.

| Provider | Before | What happens |
|---|---|---|
| Claude | Use Claude Code on this PC | You see the line that Argos adds to the settings of Claude Code and accept it. Values arrive when Claude Code answers |
| Codex | `npm install -g @openai/codex` | The page of OpenAI opens. One session for each account |
| GitHub Copilot | `winget install GitHub.Copilot` | The page of GitHub opens and asks for the code that Argos shows |
| Antigravity | `agy` 1.6.1 or newer, already signed in | Nothing to sign in |
| OpenCode Go | Create a key for Argos | Windows asks for the key |
| Gemini on the web and others | - | You type the values |

For the second account of a provider, sign in with the other account in the browser, or use a private window.

## Read the numbers

- The line below the title says how many accounts have quota left and which one comes back next.
- The overview has a row for each account and a column for each limit, grouped by what is left. Click a row to open it.
- **% left** is what remains of each limit, and the bar shows the same. The tray panel shows the tightest one.
  Below the bar is the time until the reset. A dash means that the account does not have that limit. "Unknown" means unknown, never 0% or 100%.
- Each account shows the age of its values. "Stale" is old; "reset, waiting for sync" means that a limit started again
  and its new value has not arrived.
- Claude has no schedule. Its values grow old when you do not use Claude Code.

## Which account to use

The first group of the overview, "Best for", is the recommended account. Choose there what you are going to do. The text
below says why, and "Other options" shows the rest. In Settings you choose the provider that goes
first for each task. On the page of an account you set its reserve and its priority. Argos never switches accounts.

## Insights

- **Last 30 days**: the highest use of each limit, how often it was used up, and an estimate of whether it lasts.
- **History**: choose the account and then its limit. It shows the highest use by day, week or month, and the hours in which you use it most.
- **Next resets and renewals**, and **Spending**, with the plan and price that you type on the page of each account.
- **Export**: a CSV or JSON file in Downloads, without the names of your accounts.

## Alerts

In Settings you choose the percentages, the resets, the problems and the quiet hours. Windows shows notifications
only when Argos was installed with its installer.

## Updates

Argos asks once whether to look for new versions every day. You can change it in Settings, or look now. It only asks
GitHub, and installs a version only after your click and with a valid signature.

## Your data

Everything is in `%LOCALAPPDATA%\dev.argos.desktop`. Keys and sessions are in Windows Credential Manager. Argos has no
server and no telemetry. The official programs talk to their own providers.

## Uninstall

Use Windows Settings. Argos restores the settings of Claude Code. If you also delete the data, it closes the sessions
that it opened. A Copilot session can stay in Windows, because your normal Copilot could be using the same one.

## Keys

Ctrl+1 to 4 change the page · Ctrl+R syncs · Ctrl+N adds an account · Ctrl+K lists every command.
