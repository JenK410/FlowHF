# FlowHF Launch Evidence Reconciliation V1

## Production baseline

- Public site: `https://flowhf.com/`
- Deployed Sites version: `122`
- Deployed source commit: `bfea5d13f90c5240d2bad3999a2422cb24135f28`
- Verification date: 2026-09-23 (America/Chicago)
- Automated gate: 549 passed, 0 failed, 0 skipped
- TypeScript: passed
- Production build: passed

## Production-verified

- Authenticated account hydration and server persistence survive refresh.
- Same-account multitab stale edits conflict instead of overwriting newer state.
- Preserved local edits and authoritative server state remain separately reviewable.
- Existing plan, partial workout, preferences, and zero-progress baseline survived CAS testing.
- Stripe TEST checkout activation and webhook-backed entitlement work without a client bypass.
- Scheduled TEST cancellation preserves paid-through Flow+ access.
- Profile accurately shows `Flow+ active until October 23, 2026 · cancellation scheduled`.
- D1 stores the authoritative active status and cancellation timestamp.
- Meal Plan remains accessible during the paid-through period.
- Clear Device removes the local app state presented by the UI without deleting the server account or subscription.
- Targeted keyboard, focus, form-label, selection-state, modal, and error-association accessibility checks passed.
- External-provider disclosure is shown before selection; cancel-before-send and editable-before-save behavior passed.

## Regression-verified

- Account ownership, account-switch lifetime invalidation, and cross-account isolation.
- Server-owned entitlement enforcement and Free/paid/QA separation.
- Billing signature, mode, ownership, webhook replay, stale-event, and cancellation logic.
- Private `no-store` responses and authorization before premium/provider work.
- Provider payload allowlisting, media limits, strict result parsing, sanitized failures, and no raw provider/token logging.
- Service-worker source policy excludes APIs, private media, arbitrary bundles, and authenticated/private responses from caching.
- Service-worker cleanup is scoped to FlowHF cache namespaces in executable tests.
- Workout timing, partial-session handling, completion accounting, persistence, and adaptation safeguards.
- Recipe restriction precedence, attribution, quantities, nutrition evidence, meal-slot integrity, and grocery isolation.
- Responsive/accessibility source and executable coverage.

## Tooling-blocked live evidence

### Service Worker and Cache Storage

Both available production browser runtimes deliberately remove `navigator.serviceWorker` and Cache Storage from their inspection scopes. The browser security policy also blocks Chrome's internal service-worker inspection page and prohibits raw-CDP or equivalent workarounds. Therefore these remain unobserved in production:

- active controller identity;
- exact cache names and entries;
- unrelated same-origin cache sentinel survival;
- offline reload behavior for authenticated JSON.

No production PASS is inferred from response headers or source tests alone.

### External-provider upload round-trip

The user authorized one harmless non-personal image for FlowHF/OpenRouter testing. Three bounded attempts, including one with refreshed upload tooling, timed out in the browser's file-setting operation before FlowHF confirmed file receipt. The live upload/result round-trip remains tooling-blocked; no FlowHF product failure was demonstrated.

## Future lifecycle evidence

- Actual subscription expiration/downgrade cannot be observed before October 23, 2026 without a compatible Stripe TEST Clock.
- Resubscription after expiration depends on that future state.
- These are future acceptance gates, not reasons to simulate or mutate production billing state.

## Release interpretation

No currently reproducible critical product failure remains from the completed Launch Bible repair and QA work. The public release candidate is production-deployed and its executable test suite is green. Final launch sign-off should retain the two browser-tooling evidence gaps and the future Stripe lifecycle gates as explicit limitations rather than marking them as passed.
