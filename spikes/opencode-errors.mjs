// DISPOSABLE SPIKE - not production code. Checks the documented 401 only; sends no real key.
import { redact, report } from "./lib.mjs";
const url = "https://opencode.ai/inference/go/v1/usage";
for (const headers of [{}, { authorization: "Bearer invalid-spike-key" }]) {
  const t0 = Date.now();
  const r = await fetch(url, { headers: { "user-agent": "argos-spike/0.0", ...headers }, redirect: "error", signal: AbortSignal.timeout(15000) });
  let body; try { body = redact(await r.json()); } catch { body = "<not json>"; }
  report({ withKey: "authorization" in headers, status: r.status, ms: Date.now() - t0, retryAfter: r.headers.get("retry-after"), cacheControl: r.headers.get("cache-control"), body });
}
