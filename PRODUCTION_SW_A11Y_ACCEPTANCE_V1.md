# Production Service Worker Privacy + Accessibility Spot Acceptance V1

## Target

- Site: `https://flowhf.com/`
- Current deployed candidate: v122 / `bfea5d13f90c5240d2bad3999a2422cb24135f28`
- Browsers used: Codex in-app browser and connected Chrome on Windows
- Date: 2026-09-23 (America/Chicago)
- Source, deployment, grants, subscriptions, payments, and database were not changed.

## Important session observation

The available authenticated production session identified itself as `qa-payment-01@flowhf.com`, not QA-FREE. Profile displayed `Flow+ active · $11.11 per month`. A subsequent read-only Sites D1 inspection reconciled this correctly: the account has the expected non-premium `qa_payment` grant plus one active Stripe test-mode subscription through 2026-10-23. It has no QA-FULL grant. The UI therefore agrees with authoritative server state; no entitlement leak or Free/UI inconsistency was demonstrated.

## Accessibility acceptance

| Check | Result | Browser evidence |
| --- | --- | --- |
| Home tab order has no empty/mystery stop | PASS | First 12 focus targets were named controls: Adjust My Day, Start workout, Free run, Build my own, View plan, two scheduled workouts, View meal plan, Check in, Home, Plan, Start. |
| Current navigation destination is programmatically exposed | PASS | Home button exposed `aria-current="page"` and accessible name `Home`. |
| Install control is not an unnamed decorative `+` | PASS | The visible `+` button exposed accessible name `Install FlowHF app`. |
| First onboarding textarea has an explicit accessible name | PASS | Step 1 exposed textarea `Describe what you want in your own words`. |
| Onboarding progress exposes current position | PASS | Progress indicator exposed accessible description `Onboarding progress` and values matching Steps 1, 2, 3, and 8 during navigation. |
| Height unit selector has accessible name/state | PASS | Step 3 exposed a popup control with description `Height unit` and selected value `in`. |
| Invalid numeric input is announced and associated | PASS | Age `-1` set `aria-invalid="true"`, `aria-describedby="onboarding-age-error"`, exposed `Enter an age from 13 to 100.`, and disabled Continue. |
| Correcting invalid numeric input clears invalid state | PASS | Restoring age `30` set `aria-invalid="false"`, removed the error association/text, and re-enabled Continue. |
| Selectable chip works by keyboard and exposes state | PASS | Water / pool changed `aria-pressed` `false -> true -> false` using Space; final saved selection was restored unchanged. |
| Workout repeat/audio control has a meaningful name | PASS | Control exposed `Repeat instructions for Floor bird dog`; voice control exposed `Mute voice announcements`. |
| Workout exit modal initial focus | PASS | Opening from `Close workout` focused `Resume later`. |
| Workout exit modal traps Tab/Shift+Tab | PASS | Focus sequence wrapped Resume later -> End without completing -> Keep working out -> Resume later; Shift+Tab stayed inside. |
| Escape closes modal | PASS | Escape dismissed the exit dialog. |
| Focus restores to invoker | PASS | After Escape, focus returned to `Close workout`. |

The test does not claim WCAG certification; it is a targeted production acceptance spot check.

## Service-worker and device privacy acceptance

| Check | Result | Evidence / blocker |
| --- | --- | --- |
| Browser is controlled by production service worker | BLOCKED | Both browser automation runtimes deliberately remove `navigator.serviceWorker` from their inspection scope. This is not evidence that production lacks a controller. |
| Cache names and entries before/after private API use | BLOCKED | Cache Storage is unavailable in this browser target, so absence from browser caches cannot be proved here. |
| Public assets may cache while authenticated/private APIs do not | BLOCKED | Requires a production browser exposing Service Worker and Cache Storage inspection. |
| Reload/offline does not serve stale authenticated JSON | BLOCKED | Offline/Service Worker lifecycle cannot be exercised in this browser target. |
| Unrelated same-origin cache survives FlowHF cleanup | BLOCKED | Browser tooling does not expose mutable Cache Storage for creating the bounded unrelated-cache sentinel. |
| Clear Device confirmation copy is accurate and scoped | PASS | UI states FlowHF-owned local copies/offline caches are removed while sign-in, downloads, unrelated storage, server data, subscriptions, invoices, and the account remain unchanged. Confirmation requires typing `CLEAR`. |
| Execute Clear Device | PASS with tooling limitation | After explicit user confirmation, entered `CLEAR` and activated `Clear this device only`. The app immediately returned to the unauthenticated welcome surface. The in-app browser does not expose localStorage/sessionStorage/Cache Storage inventories, so key-by-key before/after evidence remains unavailable. |
| Server account survives Clear Device | PASS | A normal reload restored the authenticated `qa-payment-01@flowhf.com` session, the same Home Flow 1 plan, Home/Beginner/moderately-active preferences, zero legitimate completed workouts, and the previously displayed Flow+ state. Server-synced data was not deleted. |

## Relevant errors and limitations

- The in-app browser exposes production DOM/accessibility semantics but not Service Worker/Cache Storage inspection.
- A connected Chrome FlowHF tab was opened successfully on production, but its inspection scope also removed Service Worker and Cache Storage APIs.
- Direct navigation to Chrome's internal service-worker inspection surface was rejected by the browser security policy. No workaround, raw CDP access, or alternate internal surface was attempted.
- The unrelated-cache sentinel, namespace cleanup, and offline authenticated-response tests therefore remain honestly blocked rather than inferred from source or headers.
- The authenticated browser session is QA-PAYMENT, not QA-FREE.
- Browser-level API inspection was blocked, but the supported Sites read-only database viewer established the authoritative entitlement source without exposing secrets or changing rows.
- No source test is substituted for missing browser Service Worker proof.
- No payment, Stripe, GPS, external-provider, QA-FULL, database, admin, deployment, or entitlement action was performed.

## Gate result

**PARTIAL / BLOCKED.** Targeted accessibility acceptance and Clear Device server-survival behavior passed. Service-worker cache privacy remains blocked by enforced browser-inspection limits. The production QA-PAYMENT session remains authenticated and isolated; no cache PASS is inferred.
