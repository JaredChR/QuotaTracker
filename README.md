# <img src="apps/desktop/icon.svg" alt="" width="40" align="center"> Argos

A local-first Windows app that shows how much quota is left in each of your AI subscriptions and when it
resets.

**[argos-quota.vercel.app](https://argos-quota.vercel.app)**: see what it does and try it with made-up data.

- **Local.** No central Argos server or telemetry. Optional phone access runs on your PC.
- **Honest.** Every number shows its source and age. Unknown is shown as unknown.
- **Careful with credentials.** Official CLIs keep their own sessions; the app does not read their tokens.

## Providers

| Provider | How | Notes |
|---|---|---|
| OpenCode Go | Official usage endpoint | Several accounts |
| ChatGPT Plus / Codex | Official Codex CLI | Several accounts |
| Claude Pro / Claude Code | Official `/usage` command of Claude Code | Uses the session that Claude Code already has |
| GitHub Copilot | Official Copilot CLI | |
| Google Antigravity | Official `agy` CLI | Opt-in |
| Others, such as Gemini web | Manual entry | |

Official CLIs talk to their own providers and may have their own telemetry.

## Install

[Read your quotas on a phone](docs/user-guide.md#phone-access) through your own private Tailscale
network. The Windows app must stay running. Reserve the HTTPS hostname for Argos.
Phone access is experimental. Installation has not been verified on both Android and iPhone.

Download the installer from [Releases](https://github.com/JaredChR/QuotaTracker/releases). It needs no
administrator rights. Windows may warn about an unknown publisher, because the installer has no paid certificate yet;
download it only from that page.

## Documentation

[User guide](docs/user-guide.md) · [Guía de uso](docs/guia-de-uso.md) ·
[Feasibility](docs/provider-feasibility.md) · [Architecture](docs/architecture.md) ·
[Integrations](docs/provider-integrations.md) · [Threat model](docs/threat-model.md) ·
[Database](docs/database-design.md) · [Design system](docs/design-system.md) ·
[Testing](docs/testing-strategy.md) · [Plan](docs/implementation-plan.md) · [Releasing](docs/releasing.md) · [Decisions](docs/adr)

Not affiliated with or endorsed by any of the providers. Licensed under either
[MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.
