# Money / Flow+ TEST lifecycle V1 evidence

Candidate: money-test-lifecycle-v1-20260918. Source-only; V109-043 is not closed in production. Serialized npm test session39284 EXIT0: TypeScript and production build passed, 410/410 tests, zero failures/skips. Relative to the 336-test baseline, 74 added tests: 66 executable domain/SQLite behaviors, seven compiled Worker endpoint harness tests, one UI/server source integration guard. Six existing access guards updated for the centralized authority. Conditions below are not 42 real Stripe journeys.

Evidence: B = executable synthetic domain behavior; SQL = actual existing migration schema and transaction statements in ephemeral in-memory SQLite, not production D1; H = compiled endpoint harness with all external fetches blocked, no authorized fixture session; G = source integration assertion, not browser evidence.

## Required conditions

1. QA checkout TEST only — B/G server qa_payment grant selects explicit TEST configuration.
2. Missing TEST key — B 503 before transport.
3. Missing TEST price — B 503 before transport.
4. No LIVE fallback — B mode-key validation; missing TEST webhook secret also fails closed. No QA bypass added.
5. TEST event at LIVE handler — B/H mode rejection.
6. LIVE event at TEST handler — B/H mode rejection.
7. Anonymous checkout — H 401 before provider/database.
8. Invalid session — H unverified bearer denied under forced offline auth (503 if verifier configured, 401 if absent); actual expired-session provider response remains untested.
9. Client owner override — B exact action body rejects extra identity fields.
10. Client arbitrary price — B rejects extra price/amount/mode fields.
11. Canonical server price — B/G exact provider price, product, mode, amount, currency and monthly interval.
12. Free/Flow+ offer only — B/G new checkout USD11.11 monthly, no annual or trial creation.
13. Reveal before paywall — G existing sequence retained; authenticated browser journey pending.
14. Missing signature — B/H rejected.
15. Invalid signature — B/H rejected, bounded timestamp and raw-body HMAC.
16. Valid TEST signature — B/H synthetic unknown event accepted and ignored without mutation; real known subscription event pending.
17. Duplicate event — SQL unique event claim and update atomic rollback.
18. Malformed event — B/H rejected.
19. Unknown event — H ignored without entitlement/database work.
20. Email cannot grant — B exact server identity/customer/subscription binding; legacy compatibility requires already owned record.
21. Success URL cannot grant — B/G read-only receipt, separate authoritative entitlement, truthful pending UI.
22. Confirmed subscription — B actual-shape paid snapshot qualifies; real Stripe positive activation pending.
23. Failed/incomplete/unpaid — B no premium; conflicting nested invoice ownership/mode/reference cannot grant.
24. Cancellation/expiration — B authoritative status/period; opening portal never revokes; paid-through active period retained.
25. Restoration — SQL stored records can be refetched; real D1 cross-device sessions pending.
26. Local storage flag — B cannot grant server access.
27. User metadata — B/G cannot create server grant.
28. QA grant independence — B qa remains separate; qa_payment does not itself give Flow+.
29. Ordinary account cannot create QA grant — B/G no metadata/body/webhook grant path; authenticated administrator endpoint acceptance remains independent.
30. Preferences preserved — SQL byte-exact unrelated profile preferences and grants unchanged.
31. Free premium denial — B actual shared authorization decision 403/G endpoint wiring; authenticated Free endpoint journey pending.
32. Paid premium allowed — B shared authoritative decision; actual paid endpoint journey pending.
33. Revoked access — B denial despite stale client flag.
34. A cannot own B — B exact profile, session reference and customer/subscription record binding.
35. Stale asynchronous A-to-B — B/G CID plus epoch guard.
36. Stale checkout callback — B/G cannot redirect or update switched account.
37. Logout — B epoch invalidates callback.
38. Same current identity — B current context may consume authoritative projection.
39. Retries — SQL duplicate/distinct event paths retain one subscription record.
40. Out-of-order events — B current provider snapshot; SQL captured-row compare-and-swap, including marker-time collision, refuses stale writes.
41. Account PUT — B/SQL/G client transient flags cannot replace billing authority. Generic unconditional account-preference PUT race remains unresolved; end-to-end persistence is NOT declared fixed.
42. Other data untouched — SQL preserves Food, workouts, check-ins, Savings and unrelated profile records.

## Root repairs

Separate TEST and LIVE webhook handlers/configuration, verified server identity before provider reads, canonical new offer validation, server-created checkout initiation provenance, provider-current subscription reconciliation rather than payload status, atomic event idempotency plus captured-row CAS, mode-aware premium verification, read-only owned receipt including nested object validation, and account-epoch guarded redirects. Existing owned monthly Flow+ prices remain supported without changing their price or granting through email. Unknown legacy mappings require review, not destructive migration.

## Database and limits

No schema migration, production data edit, real account/grant creation, configuration inspection, provisioning, payment or deployment performed. Reuses subscriptions and stripe_events; SQLite harness runs existing migration SQL only in memory.

Actual QA-PAYMENT server qa_payment grant, TEST restricted key/price/secret, TEST webhook registration at /api/billing/webhook/test and provider permissions require approved operator verification. Missing configuration returns 503, never LIVE fallback. Trusted return origin remains https://flowhf.com; local/staging checkout return behavior is not proven.

Real Stripe success/failure/delayed payment, renew/cancel/resubscribe, portal, webhook retries/order, D1 contention, authenticated account switching, mobile, keyboard/screen-reader and cross-device journeys remain pending. Client duplicate-click protection is not universal server checkout idempotency. Generic account preference PUT/import concurrency is a separate confirmed repair. Existing security/dependency and broader launch gates remain open. Tax configuration unchanged; live tax registration/compliance requires separate verification. Build retains the >500kB client chunk warning.

## Frozen source SHA-256

app/page.tsx: 788A9E516A23F4CFE26EEC965BA07E68C36D1FFE417ED443B5811A0307058CC2
lib/billing-lifecycle.mjs: 4BF6A3B7838A28CEF158255F2CB753D26D158B4E4178384D09EEDA137252A560
lib/billing-server.ts: CD2C2C3AD94ED9FD8F8BBA2293D051386A055127DC0D6F8BC9BB0B1B37B43C09
lib/entitlement-server.ts: B46D2ED8B59B371EE60F7BDB3961935905223D9CC5BD84C5E137AA4EE6CDF288
app/api/billing/checkout/route.ts: CFE862A1A505F77748232529F7E5C111757766412B1F5ADA46F57EC074B471D2
app/api/billing/entitlement/route.ts: 5A21B5C936ED5F458FC8D304264A5DE4A3E43503C652677B3722633724BDFB33
app/api/billing/receipt/route.ts: 872ADB6514304B2DC86F72F5E8C02FE1CEB7D4BA3C37B8B1A3DC949A12FE64E1
app/api/billing/portal/route.ts: CB687F22586E0C9681325BB0D0C5D2DFB9602C98E80B21E9FCE41957127E5457
app/api/billing/webhook/route.ts: 01BB72F456B2CDEA959D4DE3CAE8BED2759D5B41A85F533AA414B24513A1642E
app/api/billing/webhook/test/route.ts: C3E5155D7594EE7BBF971E70ED00E9AE7EA32E55E12FA131D90E36C69BF80A87
tests/billing-lifecycle.test.mjs: 6FA1065956372B843517E5883EBD3FC548AD37BD07E6350EB5C8630198F86348
tests/billing-api.test.mjs: 4E228706C31A06CC499CF63E8895C45859273A234C2207AC2BB584D7BBFF7C45
tests/flow-plus-access.test.mjs: 0C894A343C5E6DE35F292B252AF0E267FA4C05DD5252C147B08F94B31581C22A
