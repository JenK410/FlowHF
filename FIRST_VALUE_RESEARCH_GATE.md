# FlowHF First-Value Research Gate

## Purpose

Verify that five independent target users can move from the FlowHF landing page to a completed first workout without owner assistance. This is research evidence, not a scripted product demonstration.

Do not add features or repair isolated preferences during this gate. Only repair a problem when at least three participants encounter the same onboarding, trial, plan-generation, workout-start, workout-completion, or analytics failure.

## Participant criteria

Recruit exactly five people who:

- are beginners or recently inactive;
- want home-based fitness;
- have abandoned a rigid fitness plan because their schedule, energy, or life changed; and
- did not help design or build FlowHF.

Do not record medical details, body measurements, passwords, payment information, or other unnecessary personal information in this research file. Assign each person an anonymous ID: `FV-01` through `FV-05`.

## Consent and setup

1. Obtain permission to observe and record usability notes and timestamps.
2. Use a fresh browser profile or private window on the participant’s own device.
3. Give the participant control of the device.
4. Use a unique attribution URL for each participant:
   - `https://flowhf.com/?utm_source=first_value_research&utm_campaign=fv_01`
   - repeat through `fv_05`.
5. Do not enter information, explain controls, sell FlowHF, or rescue the participant unless they are completely blocked.
6. Never ask the participant to reveal a password or payment-card information to the observer.

## Exact opening prompt

> Imagine you found FlowHF while looking for something that could help you exercise consistently. Please use it as you normally would and talk aloud.

## Live observation record

Record the local timestamp when each milestone visibly occurs. Use `—` when it does not occur; never infer a timestamp.

| Participant | Device / viewport | Landing | Signup started | Signup completed | Trial completed | Onboarding completed | Plan generated | Workout started | Workout completed | Owner assistance required? |
|---|---|---|---|---|---|---|---|---|---|---|
| FV-01 |  |  |  |  |  |  |  |  |  |  |
| FV-02 |  |  |  |  |  |  |  |  |  |  |
| FV-03 |  |  |  |  |  |  |  |  |  |  |
| FV-04 |  |  |  |  |  |  |  |  |  |  |
| FV-05 |  |  |  |  |  |  |  |  |  |  |

For every hesitation, record the participant ID, screen, their exact short statement, what they attempted, and what happened. Do not reinterpret it during the session.

| Participant | Screen | Observation | Attempted action | Result | Completely blocked? |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

## Immediate interview

Ask each participant the same questions immediately after the session:

1. What did you expect before starting?
2. Where did you feel uncertain?
3. When did the product first feel useful?
4. What almost made you stop?
5. Would you continue using it this week? Why or why not?
6. Would you allow the $11.11 charge after the seven-day trial? Why or why not?
7. What do you think FlowHF will do for you that your current approach does not?

Record concise answers by participant ID only.

## Production-funnel reconciliation

After every session, sign in with the verified owner account and open `https://flowhf.com/admin/funnel`. Filter or compare the participant’s `fv_0X` campaign. Confirm that observed actions agree with stored events.

Expected event order:

1. `landing_viewed`
2. `pricing_viewed` when pricing enters view
3. `signup_started`
4. `signup_completed`
5. `onboarding_started`
6. `onboarding_completed`
7. `plan_generated`
8. `checkout_started`
9. `trial_started` from the verified Stripe webhook
10. `workout_started`
11. `workout_completed`

Do not mark an event as verified merely because it was observed. The owner report and observed session must agree. Never create production events manually to make the counts match.

| Participant | Campaign | Observed milestones match analytics? | Missing or extra event | Identity stitched after signup? | Notes |
|---|---|---|---|---|---|
| FV-01 | fv_01 |  |  |  |  |
| FV-02 | fv_02 |  |  |  |  |
| FV-03 | fv_03 |  |  |  |  |
| FV-04 | fv_04 |  |  |  |  |
| FV-05 | fv_05 |  |  |  |  |

## Gate calculation

For each participant who starts a workout, calculate:

`time to workout start = workout started timestamp − landing timestamp`

Sort those durations and use the middle value as the median. Do not replace missing starts with zero.

The gate passes only when:

- five participants appear with correct attribution and stitched identities;
- at least four of five complete onboarding;
- at least three of five start a workout;
- at least three of five complete a workout;
- median time from landing to workout start is under ten minutes;
- nobody needs owner assistance with payment, onboarding, plan generation, or starting the workout;
- observed milestones and analytics agree; and
- participants can explain FlowHF’s adaptive benefit in their own words.

## Decision

- **Pass:** At least three participants complete a workout, no systemic blocker exists, and the event trail reconciles. Proceed to 15 problem interviews and a 20-user paid-trial cohort.
- **Repair once:** At least three participants encounter the same first-value problem. Repair only that repeated problem, rerun automated tests, deploy, and repeat with five new participants.
- **Stop recruitment:** Fewer than three start a workout, analytics cannot reconstruct sessions, or billing/entitlement behavior is inconsistent.

## Final evidence summary

| Metric | Result |
|---|---|
| Participants | /5 |
| Completed onboarding | /5 |
| Started a workout | /5 |
| Completed a workout | /5 |
| Median landing-to-workout-start |  |
| Sessions requiring owner assistance | /5 |
| Sessions reconciled with analytics | /5 |
| Repeated friction affecting 3+ people |  |
| Gate decision |  |

