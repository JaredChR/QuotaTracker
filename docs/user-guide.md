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

## Phone access

To see your latest Windows readings on Android or iPhone, use your own private network. You need
an awake PC running Argos and [Tailscale](https://tailscale.com/download) on both devices.
The [Personal plan](https://tailscale.com/pricing) is free for eligible personal use. Installation
may require permission from the PC administrator. Another VPN may conflict with Tailscale.

1. Sign in to Tailscale on both devices with the same account. Use a trusted PC. **Before enabling
   HTTPS**, choose neutral names: [certificate logs](https://tailscale.com/docs/how-to/set-up-https-certificates)
   permanently publish the PC and network names. Reserve this hostname for Argos. Other HTTPS
   services on the same name can receive its browser cookie even on another port.
2. In Argos Settings, enable phone access. Once enabled, run this in PowerShell and leave it open:

   ```powershell
   tailscale serve --https=8444 http://127.0.0.1:47821
   ```

   If a consent page opens, **uncheck Tailscale Funnel** before enabling HTTPS. It can be selected
   by default. Use [Serve](https://tailscale.com/docs/features/tailscale-serve) only. Avoid public
   port forwarding and never bypass certificate warnings.
3. Paste the full printed `https://…ts.net:8444/` address into the phone browser. Keep `:8444/`;
   omitting the port can open another site. If this hostname already serves another site or uses
   Funnel, do not pair it. In Safari, use Share → Add to
   Home Screen; in Android Chrome, open the menu → Add to Home screen. Open the new icon and request
   access. Approve in Argos within two minutes only if you initiated the request and all eight digits
   match. Reject any other request. Before approving, you can share account and model names for
   this session. Aliases may include email addresses.
4. The page reads the PC every 30 seconds while visible and when reopened. Refresh reads the last
   saved values. The PC keeps its usual schedule. Shared names update on the next read. If hidden,
   account numbers replace aliases and may change after deletion. Unlink and pair again to change
   the permission.
5. One browser can connect for up to 24 hours. To switch browsers or move from Safari to the installed
   icon, choose **Unlink** in Settings → Phone on the PC and request access from the icon.
   To stop sharing, stop Serve with Ctrl+C and disable
   phone access in Argos. Stop Serve before exiting or uninstalling Argos. After restarting Argos,
   enable access and pair again. The page needs a live connection and sends no alerts.

If the page cannot connect, check that the PC is awake, both devices are online in Tailscale,
Serve is running, and your network policy allows TCP 8444. Tagged clients lack a user identity.
Sources checked 2027-01-01; installation on physical phones is pending validation.

## Your data

The database is in `%LOCALAPPDATA%\dev.argos.desktop`. Argos keeps keys in Windows Credential Manager.
The official programs talk to their own providers. Argos has no central server or telemetry.
Phone access shares current readings with the approved browser and, if you opt in, account and model names.
Provider credentials stay on the PC.

Deleting an account removes its history from the active database. Before changing the database structure, Argos
backs it up in `backups` and keeps up to three copies. Older copies may contain account names and history.
Restoring a copy can bring a deleted account back. Files you exported to Downloads also remain. Database backups
do not contain your keys.

## Uninstall

Use Windows Settings. If you also delete the data, Argos closes the sessions
that it opened. A Copilot session can stay in Windows, because your normal Copilot could be using the same one.

## Keys

Ctrl+1 and 2 change the page · Esc closes the account · Ctrl+R syncs · Ctrl+N adds an account · Ctrl+K searches for an account or an action · The arrows, Home and End move through the accounts. The other keys also work with the search open.
