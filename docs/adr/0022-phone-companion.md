# ADR-0022: Read quotas on a phone through Tailscale Serve

- Status: accepted. The owner chose Tailscale Serve and authorized 0.2.0 on 2027-01-01.
- Scope: Windows desktop and its embedded phone page. The public website stays separate (ADR-0021).

## Context

The owner wants automatic updates on iPhone and Android without paying store fees. Most adapters
depend on signed-in Windows programs. Each user can run the same desktop build and serve the page
privately from their own PC. No user needs to join the developer's network.

## Decision

- Enable the HTTP/1 server feature of Hyper, already in the dependency graph, with hyper-util for Tokio
  and http-body-util for responses. The server feature adds the transitive `httpdate` dependency.
  This avoids writing an HTTP parser or adding a web framework.
  The listener is off by default, runs only on `127.0.0.1:47821`, and serves embedded assets and two
  API routes. Existing outbound request restrictions remain in force.
- The user runs [Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) in the foreground.
  It terminates HTTPS on `:8444`, outside the documented [Funnel ports](https://tailscale.com/docs/features/tailscale-funnel).
  The user controls the network policy. Argos never invokes Tailscale or changes firewall rules.
- Require an untagged device with a [Serve identity header](https://tailscale.com/docs/features/tailscale-serve).
  The [proxy](https://github.com/tailscale/tailscale/blob/main/ipn/ipnlocal/serve.go) normally preserves Host.
  Local processes can supply headers too. Access also requires an independent random browser cookie
  and an explicit desktop decision on a matching eight-digit request reference within two minutes.
  `POST /api/pair` starts a request. `GET /api/snapshot` returns its pending state or, once approved,
  the read-only projection. The reference carries no authority on the network.
- One browser at a time, up to 24 hours. Unlink lets a new browser pair while Serve stays active.
  Stop or exit also revokes access. Keep server state in memory.
  Keep the cookie out of scripts and IPC. Never include internal identifiers, history
  or account secrets in the projection. Mark model-specific limits separately. The desktop compares
  request codes without disclosing the Tailscale login over IPC. Account numbers distinguish providers' accounts within a
  snapshot and can change when accounts are removed.
- On 2027-01-01 the owner requested account aliases and model names. Aliases may contain email addresses,
  so sharing is off by default and requires explicit consent at approval time for each browser session.
  Read the current names with each snapshot. Unlink and pair again to change the choice. A global
  preference could silently carry consent over to a different phone.
- While visible, the page reads the PC every 30 seconds and on return. The PC keeps its normal
  provider schedules. No service worker or offline copy. A reset invalidates the last percentage.

## Consequences and alternatives

The [Personal plan](https://tailscale.com/pricing) covers eligible personal use under
[Tailscale's terms](https://tailscale.com/docs/account/manage-plans/downgrade-plan).
It introduces a third-party account and VPN. [HTTPS certificate issuance](https://tailscale.com/docs/how-to/set-up-https-certificates)
publishes the DNS name. Use a trusted PC and dedicated hostname: [cookies are shared across ports](https://www.rfc-editor.org/rfc/rfc6265#section-8.5).
Stop Serve before closing Argos. The owner must approve another session after a restart or expiry.
The phone cannot fetch readings while the PC sleeps.

Manual QR/file transfer misses automatic updates. A hosted relay requires new infrastructure and
privacy decisions. Public HTTP on the LAN lacks the HTTPS guarantees required here. An Android APK
would leave iPhone users without a client. Native store distribution normally requires
[Apple membership](https://developer.apple.com/programs/whats-included/) or
[Play registration](https://support.google.com/googleplay/android/answer/6112435).
All external references checked 2027-01-01. Physical device validation remains pending.
