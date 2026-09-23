# Production D1 / CAS Acceptance V1

## Scope

- Production UI: `https://flowhf.com/`
- Account: `qa-payment-01@flowhf.com`
- Profile: `profile_b014e07b-83a5-4509-8aea-2a7181eae169`
- Date: 2026-09-23 (America/Chicago)
- The account's legitimate paid-through Stripe TEST entitlement was used. No grant, payment, subscription, schema, manual D1 edit, source change, or deployment was performed.

## Generic CAS and same-account multitab result

1. Two production FlowHF tabs hydrated the same QA-PAYMENT account before either tab saved.
2. Tab A changed only the display name from the legacy blank value to `QA Payment CAS A` and saved.
3. A full Tab A reload restored `QA Payment CAS A`, establishing that the accepted state reached the authoritative server record.
4. Without reloading, Tab B changed the same scalar to `QA Payment CAS B` and attempted to save from its stale hydrated state.
5. Tab B displayed: `Newer account data exists. Your unsaved edits are preserved separately; nothing was overwritten.`
6. `Retry sync` was disabled. The conflict panel offered server-state adoption, a private local copy, and a disabled non-conflicting replay because both tabs changed the same field.
7. Expanding the conflict evidence showed the preserved local snapshot with `name: QA Payment CAS B` and the latest server snapshot with `name: QA Payment CAS A`.
8. Tab B did not show `Saved`, and its stale local value did not overwrite Tab A.
9. The stale tab was closed without replaying or downloading its private snapshot.
10. Using Tab A's fresh server revision, the QA display name was normalized to `qa-payment-01`; reload confirmed persistence.

## Authoritative D1 spot check

The bounded read-only Sites D1 viewer showed one QA-PAYMENT profile row with:

- `display_name: qa-payment-01`
- `updated_at: 2026-09-23T10:06:12.254Z`
- the original three-workout plan still present
- zero completed workouts/minutes/streak
- the existing partial `Home Flow 1` workout still present with zero recorded repetitions and zero active seconds

The exact revision hash is not exposed by the production UI or bounded D1 viewer. The browser visibly exercised the real queue and conflict UI, but this harness cannot truthfully report opaque `N`/`N+1` strings or the raw HTTP response body/status. The observed product state is consistent with an accepted write followed by a stale `409`, and the UI's conflict copy proves the separate local and refreshed authoritative snapshots.

## Results

| Case | Result | Evidence |
| --- | --- | --- |
| First generic scalar save | PASS | Tab A state survived full reload and appeared in Tab B's refreshed authoritative conflict snapshot. |
| Stale same-field save | PASS | Tab B entered the explicit account conflict state; no overwrite and no false `Saved`. |
| Unsaved local intent recovery | PASS | `QA Payment CAS B` remained viewable under Preserved local edits. |
| Authoritative newer state protection | PASS | `QA Payment CAS A` appeared under Latest server state and remained authoritative until the fresh normalization save. |
| Fresh-revision follow-up save | PASS | `qa-payment-01` persisted after reload and appears in D1. |
| Existing protected record survives | PASS | Existing partial workout, plan, and zero-progress baseline remained present in the conflict snapshots and authoritative D1 row. |
| Exact revision `N`/`N+1` capture | BLOCKED | Revision hashes are not exposed by the production UI or bounded read-only D1 viewer. |
| Raw HTTP `200`/`409` capture | BLOCKED | This browser harness does not expose authenticated request/response network details. |
| Scoped premium CAS vs stale generic PUT | NOT RUN | Requires a supported, non-no-op scoped mutation plus authenticated request evidence. `Optimize My Week` is currently disabled for this QA fixture. |
| QA-PAYMENT to QA-FREE delayed-callback isolation | NOT RUN | Requires legitimate QA-FREE sign-in access and a controllable delayed authenticated request. No credential was guessed or reset. |

## Gate result

**PARTIAL PASS.** Real production generic CAS, same-account multitab conflict handling, local-intent preservation, no-false-success behavior, persistence, and protected-record survival passed. Exact revision/status capture, scoped premium race acceptance, and cross-account delayed-callback isolation remain blocked or not run in the current harness.
