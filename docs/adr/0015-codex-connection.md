# ADR-0015: Codex connection

Status: accepted by the owner with Phase 8a · 2026-12-22

**Terms.** The app-server documentation (https://learn.chatgpt.com/docs/app-server, "Auth endpoints", read on
2026-12-22) says that a local or open-source application already built on app-server authentication can continue
using it, recommends Sign in with ChatGPT, and says that it was never permitted for commercial or hosted services.
Argos is local, open source and not commercial, but new, so the text does not clearly cover it. Sign in with ChatGPT
documents no way to read the remaining quota. The owner decided to continue, with these conditions: the connection is
optional, only reads limits, shows this notice before connecting, and is removed if OpenAI does not allow it. Read the
terms again before each release.

**Decision.**
- The app starts `codex app-server` with one `CODEX_HOME` for each account and writes `config.toml` before each start,
  so that the CLI uses Windows Credential Manager. If `auth.json` appears, the session is closed or not used.
- Rust opens the sign-in address with `tauri-plugin-opener`, only on known hosts. The page has no access to the plugin.
- The CLI that waits for the browser has its own runner with 10 minutes, so other accounts continue to sync.
- The account is recorded, paused, before the sign-in. A crash leaves a visible account and never a hidden session.
- `sha2` hashes the user identifier with a random salt of this computer. It detects the same account twice, and someone
  else signing in to an existing account.
- An account is paused while someone signs in to it again. Afterwards the app checks who has the session, also after an
  error or a cancellation. If it is not surely the owner, the session is closed; if that fails, the account stays paused.

**Alternatives.** `codex login` in a terminal needs a console window and gives no result to the app. Typing the values
stays possible with a manual account.

**Consequences.** Only the npm installation of the CLI is found. The error texts are not documented; an unknown one
means only that the provider failed. After a deletion with "delete anyway", the session can stay in Credential Manager.

**Update (2026-12-26).** The owner removed the notice about the terms from the add account dialog. The user guides have it.
