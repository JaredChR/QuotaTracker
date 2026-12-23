# Security policy

There is no supported release yet.

## Reporting

Use GitHub private vulnerability reporting once the repository is public. Do not open public issues for
vulnerabilities, and never include tokens, keys or full CLI output.

## Design summary

- The app stores one kind of secret, OpenCode API keys, in Windows Credential Manager.
- Official CLIs keep their own sessions.
- All app requests use verified TLS and a host allowlist. Traffic from official CLIs is outside it.
- Updates are optional, need a click, and are refused without the signature of the owner for that exact version.

## Not protected

Malware or people with access to your Windows session can reach the same data you can. See the residual
risks in [docs/threat-model.md](docs/threat-model.md).
