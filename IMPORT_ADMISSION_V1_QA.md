# FlowHF import and request-admission V1

Candidate: `security-import-admission-v1-20260921`

Status: source candidate only. This artifact is not a production deployment or live-environment security clearance.

## Fixed

- Recipe import now parses and canonicalizes the supplied URL before any provider request. It rejects non-HTTPS URLs, credentials in URLs, nonstandard ports, trailing-dot hosts, dotless/internal/reserved names, numeric IPv4 variants, IPv6 literals, localhost and private/link-local/carrier-grade ranges.
- Automatic import is restricted to exact supported public platform hostnames. A valid public URL on another hostname is never fetched by the server; it returns an editable incomplete draft with the original source link and an explicit manual-entry notice.
- Supported oEmbed requests use fixed provider endpoints. Direct supported-platform document requests disable redirects. Both paths have abort deadlines and actual streamed response-byte limits.
- Recipe JSON-LD parsing is bounded by response bytes, tree depth, node count, array length and string length, and rejects prototype-shaped keys and nonfinite values. Missing details remain uncertain instead of being fabricated.
- Shared request admission now enforces declared and actual streamed-byte caps before body consumption for account saves, workout adaptation, meal optimization, billing checkout, billing portal, billing webhooks and access-grant administration. Timeout/abort cancels the reader where supported.
- Stripe webhook verification still receives the exact admitted raw text, and signature verification remains before JSON parsing and before mutation.
- Access-grant input is runtime-validated and provider/database failures now return controlled private/no-store responses without exposing upstream messages or mutating records.

## Runtime egress decision

The inspected application/runtime exposes `fetch`, but this repository does not configure DNS resolution pinning or a private-egress firewall for arbitrary user-selected hosts. Therefore arbitrary public recipe URLs are intentionally **manual only**. Automatic server fetching is limited to exact supported platform hosts and fixed oEmbed endpoints; this removes user-chosen DNS targets from that path. Infrastructure DNS/TLS compromise resistance is not proven by source validation and remains an environment acceptance item.

## Test results

- Final serialized `npm test`: exit 0; TypeScript and production build passed; **530/530 tests passed**, zero failures, cancellations, skips or todos.
- Focused import/admission suite: **15/15 passed**.
- `git diff --check`: exit 0, with only existing Windows LF/CRLF notices.

Revalidation after the later account-CAS conflict-recovery addition on 2026-09-22: focused import/admission remains **15/15**; one serialized `npm test` completed with TypeScript and production build green and **531/531 tests passed** (zero failures, cancellations, skips or todos); `git diff --check` remained exit 0 with only the same line-ending notices. All import/admission and lockfile hashes below remained unchanged.

The new suite executes canonical URL rejection, exact automatic-host/manual-fallback policy, declared and actual stream caps, cancellation and timeouts, bounded JSON/JSON-LD qualification, denial before provider work, provider attribution without invented recipe content, sanitized provider failure, and admission/signature/mutation ordering guards.

## Remaining acceptance blockers

- No live provider, real DNS/TLS/worker-egress or production redirect behavior was exercised.
- No authenticated production Supabase/D1 account, real administrator grant, real Stripe request/webhook, or browser journey was used.
- Fresh dependency advisory evidence remains unavailable because dependency metadata disclosure was not authorized; the lockfile was not changed.
- Recipe search and grocery-store provider responses are outside this bounded change and are not newly claimed as streamed or production-verified.
- Automatic import supports only the exact listed platforms; other valid public recipe pages require the manual editable path until a safe server-side retrieval service with DNS/IP revalidation and egress controls exists.

## Scope and data safety

No dependency, schema, environment, credential, account, database row, payment, provider configuration or deployment was changed. No real user information was read or written.

## SHA-256 evidence

- `lib/request-admission.mjs` `67EC35E8B4BA0F2A8BFD91F47F9B0CD96546F9C9B15BCC4267CDEA1E3FA4BDA6`
- `lib/recipe-import-policy.mjs` `E2FE49B21EA64E6BCF3CD6489BB20C0257D33B584AB5FE447403168AE9A8EB27`
- `app/api/recipes/import/route.ts` `E78FBAF5D0FB2E7ADAC8676727A1A72F7248543B77169C7B4DDE726C78D73053`
- `app/api/account/state/route.ts` `66C9729B476CED8508EDE66AE4C99E0913465BA8FE37F3CF8264185908108B4D`
- `app/api/workouts/adapt/route.ts` `7A972ED7409DFE78B0FA3C74692F29512DAA135753DC1FD680BBACE31B6DEACD`
- `app/api/meals/optimize/route.ts` `C28D5B4E9221A55F84BFB6117B02D3D4CFD7FC0586232649F1B9411111B5930B`
- `app/api/billing/checkout/route.ts` `E7222C5837B89DBF5C0D8519A655F29AC134B8CCAEB38513DF6C37B6D40DD401`
- `app/api/billing/portal/route.ts` `A420DC9C81297FC0CE9B264CA84258733093ABC709FE7C08AAACF36422B080DD`
- `app/api/billing/webhook/route.ts` `26069E2BDC510FE625851F9D595EE665461373E8DADAA0B7E704D15587DFEA1C`
- `lib/billing-server.ts` `869CA755C420AF09C790B9AC73D492F74F2A84EC9142F4C9310DC6A4887D9F07`
- `app/api/admin/access-grants/route.ts` `E76EC1184F4FD18BE02E9079B26ADA4C0ADD9E04CB1A05A8482ED36DDA005CA7`
- `tests/import-admission.test.mjs` `AF19C975D7FE43873CE32F4CC122F5CE0D9152BE75C4214FAAFD6C48F9CAB211`
- `package-lock.json` `2AABBEEAD4FFFB47B429AFC37A635951A53DA6370B9B7D56BE4DD602D20E8F38` (unchanged)
