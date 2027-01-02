# Threat model (STRIDE)

## Assets

A1 provider sessions held by official CLIs · A2 OpenCode API keys · A3 usage history and account
aliases · A4 updater signing key · A5 integrity of the displayed numbers · A6 the user's
`settings.json` for Claude Code.

## Trust boundaries

B1 webview ↔ Rust · B2 app ↔ network · B3 app ↔ child CLIs · B4 app ↔ file system and OS store ·
B5 app ↔ settings of Claude Code, only to undo an old change · B6 build and release pipeline ·
B7 approved phone browser ↔ Tailscale Serve ↔ loopback listener (ADR-0022).

## Threats

| ID | STRIDE | Threat | Boundary | Mitigation | Verified by |
|---|---|---|---|---|---|
| T01 | I | API key read from disk | B4 | OS store only; no key in SQLite, config or logs | Test scans the data directory for a canary key |
| T02 | I | CLI token written in plain text | B3 B4 | Codex keyring mode; sync refused if `auth.json` appears, or a GitHub token in the Copilot `config.json` | Contract test |
| T03 | I | Secret reaches the webview | B1 | Native prompt; the secret type lacks `Serialize`, `Debug`, `Display` and `Clone` | Compile-fail tests |
| T04 | I | Leak through logs or crash dumps | B4 | The app writes no log and sends no crash report; errors are codes without provider output | Lint against `print`; review of dependencies |
| T05 | S I | Session mixing between accounts | B3 | Profile per account, clean environment, `gh` hidden; abort unless `authType` is `user` | Two-profile test |
| T06 | T E | XSS in the webview | B1 | Strict CSP, no remote content, no raw HTML, isolation pattern | CSP test, lint rule |
| T07 | E | Abuse of IPC | B1 | Minimal capabilities per window; validated DTOs; no `shell`, `fs` or `http` plugins | Capability snapshot test |
| T08 | T | SQL injection | B4 | SQLx macros with bound parameters only | Lint and review |
| T09 | S E | Fake CLI executable | B3 | Absolute path, known install locations; the account shows the path and warns when it changes | Runner tests, test of the warning |
| T10 | T E | Argument or environment injection | B3 | Fixed arguments, no shell, allowlisted environment | Runner tests |
| T11 | D | CLI hangs or floods output | B3 | 45 s deadline, Job Object, 1 MiB cap | Fake CLI tests |
| T12 | S T | Network interception | B2 | rustls verification always on, redirects disabled, host allowlist | Tests with a bad certificate and a redirect |
| T14 | T | Damage to Claude Code settings | B5 | The app only restores its own old change: conditional, atomic write | Tests that compare every byte |
| T15 | T | Malicious dependency | B6 | Lockfiles, `cargo deny`, `cargo audit`, `pnpm audit`, install scripts off by default, pinned actions | CI |
| T16 | T E | Malicious update | B6 | Signature of the owner that includes the version; HTTPS; only releases of this repository; installs only after a click; the key is in a protected environment that the build job cannot read (ADR-0017) | Tests with a changed installer, another key, an old version and another address |
| T17 | T E | Path traversal or link attack on delete | B4 | Canonicalise, require parent, refuse reparse points | Tests with junctions |
| T18 | T | Provider returns false or changed data | B2 B3 | Strict parsing, `Unknown` on doubt, degraded state | Contract tests |
| T19 | R | User cannot tell what the app did | all | Each account shows its last value, its age, its source and the cause of the last failure. There is no log of the past | UI tests |
| T21 | T | The uninstaller leaves the app in the settings of Claude Code, or credentials behind | B4 B5 | The uninstaller runs `--uninstall`, and `--delete-data` when the user deletes the data. If the database cannot be read, every credential of the app is deleted | Trial installation, test with damaged data |
| T22 | I T | An exported file shows who the user is, or runs a formula in a spreadsheet | B1 | No account names; CSV texts are escaped; an existing file is never replaced | Export tests |
| T20 | D | Excessive requests cause account limits | B2 B3 | Minimum interval, backoff, circuit breaker | Scheduler tests with a fake clock |
| T23 | S I | Unapproved browser reads private quotas | B7 | Explicit desktop approval and a short-lived HttpOnly cookie bound to the Serve host and login | Session tests |
| T24 | I | Phone receives unapproved names, internal IDs, keys or history | B7 | Dedicated projection, names only with per-session consent, no-store responses | Projection and session tests |
| T25 | D | Repeated phone refreshes consume quota | B7 | Only read existing local measurements; no provider or scheduler commands | Route review |

## Webview policy

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self';
connect-src ipc: http://ipc.localhost; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

The isolation pattern adds its own frame source, which Tauri injects at build time. The final header is
checked by a test in the packaged app. Dynamic widths use CSSOM, so `unsafe-inline` is not needed.

## Logs

There are none. If one is ever added, it accepts typed fields only (identifiers, provider, error kind, duration), and
never text from a provider.

## Review of Phase 10

On 2026-12-22 each row was compared with the code. Three promises did not exist and the table now says what is true:
there is no log to redact (T04), no history of syncs (T19) and, at that time, no updater (T16). New rows: T21.

## Residual risks: what this model does not protect against

- R1 Malware running as the same Windows user can read the OS store, CLI sessions and app memory.
- R2 An administrator, or someone with the unlocked session, has the same access.
- R3 Traffic made by official CLIs is outside our host allowlist and can include their own telemetry.
- R4 Withdrawn: the Copilot CLI now talks over its own pipes and opens no port.
- R8 The official Copilot CLI login requests broad GitHub scopes, including `repo`, `gist` and `codespace`. The
  token stays in the CLI's own store, but its theft would expose more than quota. The user guides say so.
- R11 Windows keeps the notifications in its own history until the user clears them. They have the name of the account
  and the limit, never a credential.
- R10 Deleting a Copilot account leaves its GitHub credential in Windows, because the normal Copilot CLI of the same
  user shares it. The app says so before deleting.
- R5 A compromised provider or official CLI can return false data or steal its own session.
- R6 `zeroize` reduces exposure in memory but cannot remove copies made by the OS or libraries.
- R7 Until releases have Authenticode signatures, users cannot verify the publisher in Windows.
- R9 Windows can bring back a deleted credential if another program writes to Credential Manager at the same
  instant (ADR-0011). The entry stays encrypted for the same Windows user. At each start the app
  deletes its entries that belong to no account.

- R12 Use a trusted PC, reserve its HTTPS hostname for Argos (cookies span ports), and stop Serve
  before closing the listener. Only approve a code requested on your own phone. Local processes
  are outside the identity guarantees of the Tailscale proxy. See ADR-0022.

The app is not claimed to be invulnerable.
