# FlowHF v122 Release Acceptance

## Release identity

- Status: production deployed with two unresolved acceptance-evidence gaps and no demonstrated critical product failure
- Public URL: `https://flowhf.com/`
- Sites version: `122`
- Source commit: `bfea5d13f90c5240d2bad3999a2422cb24135f28`
- Evidence date: 2026-09-23 (America/Chicago)

## Build and automated gates

| Gate | Status | Evidence |
| --- | --- | --- |
| Full automated suite | PASS | 549 passed, 0 failed, 0 skipped |
| TypeScript | PASS | `tsc --noEmit` completed successfully |
| Production build | PASS | Production build completed successfully |
| Production dependency security | PASS | 0 production vulnerabilities and 0 high/critical audit findings |
| Source consistency | PASS | `git diff --check` completed successfully |

## Critical acceptance gates

| Gate | Status | Evidence |
| --- | --- | --- |
| Public production load | PASS | Production site loaded at `flowhf.com` |
| Authentication, refresh, logout, and rehydration | PASS | Authenticated state and server-owned data restored correctly |
| Free and Flow+ entitlement boundaries | PASS | Free denial and server-authorized Flow+ access observed |
| Account persistence and isolation | PASS | Ordinary account persistence, switching, and stale-write conflict protection observed |
| Workout partial/resume and truthful Progress | PASS | Partial activity remained partial; completed activity used truthful records |
| Responsive and mobile acceptance | PASS | Production acceptance completed across the tested viewport matrix |
| Accessibility spot acceptance | PASS | Keyboard, focus, labels, modal, selection-state, and error association checks completed |
| Clear Device behavior | PASS | Local state cleared without deleting server-owned account/subscription data |
| Stripe TEST activation | PASS | Checkout and webhook-backed entitlement observed |
| Stripe cancellation scheduling | PASS | Authoritative cancellation state persisted while paid-through access remained active |
| Cancellation disclosure | PASS | Profile displayed `Flow+ active until October 23, 2026 · cancellation scheduled` |
| Provider disclosure and security boundaries | PASS | Disclosure, cancel, editability, allowlists, auth, limits, parsing, sanitization, and private/no-store coverage passed |
| Anonymous private API denial | PASS | Anonymous access denied with private/no-store behavior |
| Service Worker / Cache Storage runtime proof | BLOCKED | Available controlled browsers do not expose the required Service Worker and Cache Storage inspection surfaces |
| External-provider live upload round-trip | BLOCKED | File-picker automation timed out before FlowHF confirmed receipt; no product failure was demonstrated |
| Actual Stripe expiration/downgrade | FUTURE | Scheduled for 2026-10-23; compatible TEST Clock was unavailable |
| Post-expiration resubscription | FUTURE | Requires the future expiration state above |

## Acceptance references

- `LAUNCH_EVIDENCE_RECONCILIATION_V1.md` — consolidated production and regression evidence
- `PRODUCTION_SW_A11Y_ACCEPTANCE_V1.md` — Service Worker, Cache Storage, responsive, and accessibility evidence
- `PRODUCTION_PROVIDER_ACCEPTANCE_V1.md` — external-provider disclosure, security, and upload evidence
- `STRIPE_TEST_LIFECYCLE_ACCEPTANCE_V1.md` — TEST checkout, activation, cancellation, and paid-through lifecycle evidence
- `PRODUCTION_D1_CAS_ACCEPTANCE_V1.md` — multitab conflict and data-integrity evidence

## Explicit limitations

The following are not marked verified:

1. Live Service Worker controller identity, actual Cache Storage entries, unrelated-cache sentinel survival, cleanup behavior, and offline authenticated-JSON behavior.
2. One complete external-provider upload/result round-trip using the already-approved harmless test image.
3. Stripe expiration/downgrade and subsequent resubscription after the scheduled end date.

An ordinary unrestricted human-controlled browser may later execute only the first two manual checks. The Stripe checks remain future lifecycle acceptance unless a compatible TEST Clock becomes available.

## Release conclusion

No known P0 or P1 product failure remains from the executed production acceptance. The two blocked checks are evidence gaps caused by the enforced browser tooling, not inferred passes and not demonstrated FlowHF failures. No additional source repair is justified by the current evidence.
