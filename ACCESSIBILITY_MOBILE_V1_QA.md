# Accessibility / Mobile V1 — source evidence

Frozen candidate: accessibility-mobile-v1-20260918. Scope V109-053–068 only, plus the directly dependent install-help modal. Not deployed; no production defect closure claimed.

## Root causes and repairs

Residual fixed/viewport-width layout rules and tiny scoped text caused narrow-screen risk. Home actions now use a bounded static single-column grid below 620px; recipe/install widths use containing width rather than 100vw. Final scoped overrides improve navigation, meal, progress, profile/account and workout secondary text without changing global typography. Composer and instruction buttons have bounded 44px minimum targets. Install help scrolls internally and uses the existing shared focus containment/restore utility.

Numeric inputs lacked linked invalid-state feedback despite existing validation. A shared presentation helper now connects existing weight/macro errors to unique field IDs; corrected fields clear associations. Nullish display preserves entered zero for existing validation. One inventory selection chip now exposes its existing selected state.

Already-correct source behavior is regression-protected, not falsely reported as newly repaired: navigation aria-current, onboarding field names/progress semantics, height-unit selection, most selected chips, repeat-instruction names/current cues, workout-exit containment, and account-modal safeguards. Home has no historical decorative mint-plus action to remove; the legitimate named installation action remains.

## Test results

Focused suite: 26/26. Full serialized npm test session 52981: EXIT 0; TypeScript and production build succeeded; 479/479 tests, zero failed/cancelled/skipped. Added 17 checks: eight executable isolated component/helper/fake-DOM behaviors and nine source guards. These are not live-browser geometry, keyboard-event, screen-reader, D1 or Stripe acceptance tests.

## Required-condition evidence map

The 59 conditions are evidence requirements, not 59 separately executed browser tests.

| Conditions | Evidence |
| --- | --- |
| 1–4 Home reflow, static actions, widths, install scrolling | CSS/source guards; install shared-containment wiring |
| 5–12 nav, meal, day, progress, profile/account, workout readability and scoped typography | Final parsed CSS guards; larger values retained |
| 13–17 decorative glyphs, tab stops, legitimate controls | Actual Home AST/source guards |
| 18–21 mobile/desktop active and inactive navigation state | Executed actual aria-current expression and visual-state source match |
| 22–27 all onboarding goals, limitations, likes, allergies and custom text names | Actual Builder AST label guards |
| 28–31 stepper min/max/current and changing step | Isolated actual JSX renderer for steps 1, 7, 20; dynamic visible heading guard |
| 32–34 height unit, selected value, existing labeled sliders | Isolated native-select renderer and source guards |
| 35–38 invalid, linked, cleared and unique numeric errors | Executable presentation helper, actual macro expression, existing validation and ID guards |
| 39–42 selected/unselected chips, shared visual state, native button semantics | Isolated actual Choice handler/rerender and chip AST guards; browser keyboard event still pending |
| 43–45 repeat/audio names and current exercise | Actual instruction-handler/name source guards |
| 46–52 workout dialog name, containment, Tab both ways, Escape, restoration, background inert | Existing actual shared containDialog fake-DOM tests plus two added empty-dialog/disconnected-trigger tests; actual workout wiring guard |
| 53–59 Account Revision, Money, Food, Training, Progress, Life Happened, Savings regressions | Full existing regression suite included in 479/479; no live service acceptance implied |

## Remaining release verification

Coordinator browser operator must verify 320/360/375/390/414/430px, tablet and desktop actual geometry, computed fonts/cascade, touch targets, long calendar titles, keyboard obstruction, iPhone safe areas, native keyboard activation, focus/Escape/return behavior and screen-reader announcements. Actual install availability/prompt behavior also remains device-dependent. No real accounts, database, payments, GPS, schema, dependencies or deployment changed in this batch. Existing server data and legitimate dirty-worktree changes preserved.

## SHA256 source snapshot

| File | SHA256 |
| --- | --- |
| app/page.tsx | 14C745AA0CB03EAF23F1E9A8238B3B8463D61448EBC01E7C277D2E61BEB67C3D |
| app/globals.css | 350091A4814DFCDCBD742BAF49DA0601D08EEBDE31763F4248069DC3314DF1E9 |
| lib/accessibility-state.mjs | 3282B46FC9EB5779551F8BC6372A5D08E22C5641F8FC943EBA28DDEA36D2AC9B |
| tests/accessibility-mobile.test.mjs | A6E8C5A8C486DD0F82A98DC34C44724D18814556D4452563D84A3A960A1C850E |
| tests/dialog-focus.test.mjs | 38CCA450A324E7ED08B92953764629FABBBBACFC6188CAA2FFD21DEB550ECED1 |

Shared page hash supersedes earlier page snapshots only; their independent domain/server repairs remain unchanged.
