# User guide

[Español](guia-de-uso.md)

Argos shows how much is left in each of your AI subscriptions and when each limit starts again. It only observes: it never
switches accounts and never sends a prompt.

## Install

Run the installer. It needs no administrator rights. The first versions have no publisher signature, so Windows
SmartScreen can warn you. Download it only from the releases of the project, and compare its SHA-256 with the one in
`SHA256SUMS.txt` on the same page if you have doubts.

## Add your accounts

Press Ctrl+N and choose the provider.

| Provider | Before | What happens |
|---|---|---|
| Claude | Claude Code 2.1.354 or newer, already signed in: open a terminal and type `claude` | Nothing to sign in. It counts all your use of Claude, also in the desktop app |
| Codex | `npm install -g @openai/codex` | The page of OpenAI opens. One session for each account |
| GitHub Copilot | `winget install GitHub.Copilot` | The page of GitHub opens and asks for the code that Argos shows |
| Antigravity | `agy` 1.6.1 or newer, already signed in | Nothing to sign in |
| OpenCode Go | Create a key for Argos | Windows asks for the key |
| Gemini on the web and others | - | You type the values |

For the second account of a provider, sign in with the other account in the browser, or use a private window.

Before you connect, this is good to know:

- **GitHub Copilot**: its CLI asks GitHub for broad permissions, which include your repositories and gists, and Argos
  can't reduce them. The CLI keeps the session in Windows Credential Manager.
- **Claude**: Anthropic restricts automated access to its services and says nothing about the command that Argos runs.
- **Codex**: OpenAI lets local or open source apps that already use this access go on, and doesn't say what happens with
  new ones.
- **Antigravity**: Google lets other programs run its CLI unchanged. Its terms don't mention this command.

Argos only runs the official programs, never sees your session, and you can pause an account at any time.

## Read the numbers

- Quotas has a row for each account, always in the same place. Click a row to open it, and press Esc to close it.
- The number of a row is about the limit in the Limit column, the one that stops the account first. The last column says when it resets.
- **% left** is what remains, and the bar shows the same. A used up limit shows when it comes back. "Unknown" means unknown,
  never 0% or 100%. The tray panel has the same rows, and a click on an account opens it.
- A row says nothing about age when its values are recent. "Not updated for" warns about old ones; "already reset, waiting for an update" means that a limit started again
  and its new value has not arrived.

- The lists above the accounts filter them by limit, provider or what is left. Choose "Weekly" to see that limit in every account.
- A small icon spins next to each account being updated. You can sync another account while you wait.
- Pausing automatic sync from the tray or search cancels queued checks. Checks already in progress can finish.
  You can still manually sync accounts you haven't paused individually.
- If Argos can't read the pause setting at startup, automatic sync stays paused until you resume it.

## One account

It has three parts:

- **Limits**: what is left in each one and when it starts again. It warns if one may run out first at the current rate.
- **History**: pick a limit and group the readings by day, week or month. Highest usage and the number of times the
  limit ran out cover the last 30 days, 12 weeks or 12 months, including the current period. Peak hour uses increases
  observed in the last 90 days.
- **Account**: the subscription that you type, the name, automatic sync, where the data comes from, and deleting it.

"At this pace" estimates whether your quota will last until it resets. Argos needs readings from the same period
spanning at least 30 minutes. If the latest reading is over three hours old or the earliest predicted time has
passed, the estimate disappears until enough new data arrives.

Settings, Data exports a CSV or JSON file to Downloads, without the names of your accounts, and adds up what your
subscriptions cost.

## Alerts

The bell shows how many notifications you haven't seen. Open it and select a notification to go to its account.
Press Esc to return to the bell. Marking a notification as seen keeps it in the list and removes it from the
count. You can also clear the list. If a change fails, the list shows a message and you can try again.
In Settings you choose the percentages, the resets, the problems and the quiet hours. Windows shows notifications
only when Argos was installed with its installer.

## Hours

Settings, General has a switch for the 24-hour clock. It changes every time that Argos shows.

## Updates

Argos asks once whether to check for new versions every day. You can change it in Settings, or check now. It only asks
GitHub, and installs a version only after your click and with a valid signature.

## Your data

Everything is in `%LOCALAPPDATA%\dev.argos.desktop`. Keys and sessions are in Windows Credential Manager. Argos has no
server and no telemetry. The official programs talk to their own providers.

Deleting an account removes its history from the active database. Before changing the database structure, Argos
backs it up in `backups` and keeps up to three copies. Older copies may contain account names and history.
Restoring a copy can bring a deleted account back. Files you exported to Downloads also remain. Database backups
do not contain your keys.

## Uninstall

Use Windows Settings. If you also delete the data, Argos closes the sessions
that it opened. A Copilot session can stay in Windows, because your normal Copilot could be using the same one.

## Keys

Ctrl+1 and 2 change the page · Esc closes the account · Ctrl+R syncs · Ctrl+N adds an account · Ctrl+K searches for an account or an action · The arrows, Home and End move through the accounts. The other keys also work with the search open.
