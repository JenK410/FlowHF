# QA Entitlement Reconciliation V1

## Scope

Read-only production acceptance-enablement for the existing FlowHF Site. No account, entitlement, grant, subscription, payment, database, source, or deployment mutation was performed.

## Authoritative source

- Sites project: existing FlowHF production Site
- Database binding: `DB`
- Tables read through the bounded Sites D1 viewer: `profiles`, `access_grants`, `subscriptions`, and `stripe_webhook_events`
- No arbitrary SQL was used.

## Account isolation and entitlement findings

| QA account | Profile | Grants | Subscription | Authoritative result |
| --- | --- | --- | --- | --- |
| QA-FREE-01 | Separate production profile exists | None | None | Free |
| QA-FULL-01 | Separate production profile exists | One non-expiring `qa` grant | None | Flow+ QA entitlement; no payment subscription |
| QA-PAYMENT-01 | Separate production profile exists | One non-expiring `qa_payment` grant | One active test-mode subscription through 2026-10-23 | Flow+ through active Stripe TEST subscription; `qa_payment` itself does not grant premium |

The QA-PAYMENT browser identity matched its production profile. The UI statement `Flow+ active · $11.11 per month` is consistent with authoritative server state. No cross-account entitlement inheritance, QA-FULL grant leakage, or client-only entitlement was demonstrated.

## Stripe TEST evidence already present

The production event ledger contains distinct processed TEST lifecycle events for:

- `checkout.session.completed`
- `customer.subscription.created`
- `invoice.paid`
- `customer.subscription.updated`

The subscription row is active and test-mode. Browser refresh and Clear Device rehydration both restored Flow+, establishing persistence from server state rather than local storage.

Cancellation and paid-through behavior were subsequently verified in Stripe TEST and production FlowHF; see `STRIPE_TEST_LIFECYCLE_ACCEPTANCE_V1.md`. Expiration/downgrade, resubscription, and forced duplicate/stale webhook replay remain unverified.

## Remaining access blocker

QA-FULL's server-side entitlement is correctly present. Interactive acceptance remains blocked only by legitimate sign-in credential access. Passwords were not guessed or reset, and no global/client bypass was created.
