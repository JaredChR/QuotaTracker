# ADR-0012: HTTP client and TLS library

Status: accepted with Phase 5 · 2026-12-21

**Decision.** Reqwest 0.13 without default features, with `rustls` and `system-proxy`. Cryptography comes from
`aws-lc-rs`, the default of Reqwest. Certificates are checked by Windows through `rustls-platform-verifier`, so
company certificates installed in Windows work and nothing has to be disabled.

An address can be requested only through `Endpoint`, which is built from a constant and accepts only HTTPS and
hosts of a fixed list. There is no function that takes an address at run time.

**Why not the Windows TLS library.** `native-tls` stays forbidden in `deny.toml`: one TLS library for every
platform is easier to test.

**Consequences.** `aws-lc-sys` compiles C and assembly code. The ISC licence, which is permissive, is now accepted.
HTTP/2, cookies and compression are not compiled in. The library keeps its own copy of the key while a request
runs, which `zeroize` cannot clear (residual risk R6).
