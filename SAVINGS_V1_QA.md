# Savings V1 source QA evidence — 2026-09-18

Candidate: meal-savings-v1-20260918. Final serialized gate23697: TypeScript and production build passed; 336/336 tests, zero failures/skips. Savings adds 47 tests: 45 executable domain/account behaviors, one compiled anonymous endpoint authorization test and one UI/server integration source guard. The 70 requirements below are conditions, NOT a claim of 70 separate tests or successful live-account/browser journeys.

Evidence keys: **B** = executable behavior in meal-savings.test.mjs or meal-savings-account.test.mjs; **R** = unchanged existing regression suite in the same full gate; **G** = source integration guard, not a browser assertion. Authentication-enabled database writes, compare-and-swap contention, account/device switching, viewport/keyboard/screen-reader and paid QA flows are still independent release checks. Synthetic quote fixtures test arithmetic only; the app has no pricing adapter and receives no quotes.

1. Positive explicit weekly budget — B weekly budget validation.
2. Blank/zero/negative/nonfinite/coerced budgets — B budget validation and server-save rejection.
3. No supplied budget yields no default — B budget validation.
4. Budget never overwrites macros — B deep unchanged source/targets context and account confirmation.
5. Budget never changes restrictions — B unchanged source context.
6. Known exact pantry quantity — B exact coverage projection.
7. Unknown pantry amount remains unknown — B unknown quantity.
8. Compatible units convert — B cups/ml coverage.
9. Incompatible units require review — B mass/volume mismatch.
10. No density guessed — B incompatible dimensions; R grocery-basket tests.
11. Search does not deplete stock — R narrow search source guard and pure basket behavior; live UI pending.
12. Planning does not deplete stock — B unchanged source context/actualDepletion false.
13. Shortfall formula — B required minus compatible pantry.
14. Exact coverage — B exact pantry coverage.
15. Insufficient coverage — B positive shortfall and zero projected remainder.
16. Unknown pantry does not assert sufficiency — B unknown stock.
17. Unknown recipe yield/measurement — B unknown yield; R quantity tests.
18. Repeated required quantities aggregate — B repeat occurrences.
19. Pantry subtracted once — B repeated occurrences; R grocery-basket aggregation.
20. Explicit known leftovers — B exact source and creation/status validation.
21. Unknown leftover portions — B unknown servings => unknown requirement.
22. Compatible leftovers reduce need once — B three portions allocated across two slots.
23. Different source/owner/recipe fingerprint cannot cover — B invalid leftover cases.
24. No phantom leftovers — B actualLeftoversCreated empty; batch surplus zero.
25. Suggestions do not mutate existing leftovers — B deep unchanged original records/context.
26. Batch yield/household scaling — B projected batch grouping and server action validation.
27. Repeat scaling — B aggregate repeats and batch multiplier.
28. Surplus only if supported — B exact serving count produces zero surplus; no extra production invented.
29. Unknown yield never guessed — B unknown-yield batch exclusion.
30. Household changes use same engine — B 3-serving grouping and stale household confirmation rejection; R scaling.
31. Allergy/restriction overrides pantry — B hard-rule projection exclusion.
32. Allergy/restriction overrides leftovers — B valid stock cannot activate unsafe meal.
33. Ambiguous ingredients/preparations require review — B raw/cooked/unspecified/multiple preparation qualifiers; R restriction alias tests.
34. Conflicting source records fail closed — B same-ID conflicting versions and exact source fingerprint.
35. Period conflicts fail closed — B hard-rule cases and unknown metadata; R meal-period tests.
36. Complete reliable quote basket — B fresh exact-unit quote and budget variance.
37. Partial quotes remain subset — B one priced line plus one missing line.
38. No quotes => Not available — B absent quotes, including fully owned pantry.
39. No universal cheapest claim — B selected-store/fulfillment quote filtering; source does not rank chain averages.
40. Ingredient cost per serving needs complete yield/price coverage — B cost allocation.
41. Missing yield withholds per-serving cost — B cost allocation.
42. Missing ingredient price withholds full cost — B cost allocation and partial basket.
43. Preview does not change calendar — B deep original account/context equality.
44. Preview does not change pantry — B deep context equality.
45. Preview does not change leftovers — B projection immutability/no actual records created.
46. Preview does not reset checkmarks — B unchanged account/context check arrays; preparation-aware legacy explicit markers.
47. Confirm applies exact listed selected slots — B account confirmation IDs/title; G explicit confirm UI and protected route.
48. Stale preview rejects — B changed household/preferences, modified preview, foreign owner; G SHA/full-row CAS. Live DB concurrency pending.
49. Manual/locked meals preserved — B both pure and account preview tests; G aria-pressed Keep controls.
50. Hard restrictions preserved — B forbidden candidate cannot adopt; R centralized restriction regressions.
51. Household preserved — B confirmation retains selected household and stale mismatch rejection.
52. Period preserved — B wrong-period candidate excluded; R declared metadata tests.
53. Ingredient reuse does not change unrelated meals — B selected-slot-only confirmation and whole-week stock dominance.
54. No improvement returns no-op — B locked/manual/unsafe/unknown-target scenarios.
55. Pantry usage summary reflects real inputs — B calculated projection values; G quantities UI. Browser evidence pending.
56. No unsupported saved-dollar claim — B savedDollars null in no-quote and preview results.
57. Only known priced subset — B partial line totals/unknown full total.
58. No baseline means no saved-X output — B savedDollars null; G UI explicitly unavailable.
59. Cost basis is factual — B product-subtotal-only basket, ingredient-consumption per-serving basis, no fees folded in.
60. Normalize/serialize/hydrate survives — B actual persistedAccountState and normalizeAccountFrame roundtrip.
61. Unrelated save retains settings/history — B unchanged account fields and literal legacy preservation.
62. Cross-CID rejection — B context/save ownership and central frame guard; compiled anonymous API denies claimed foreign owner. Authenticated cross-account live test pending.
63. Stale callback cannot update next owner — B existing central owner/epoch guard executes no stale callback; G request cancellation/signature guards. Actual tab/device switching pending.
64. Same-ID retry idempotent — B exact leftover retry and immutable source edit; new-UUID duplicate source/time rejects.
65. Quarantined/uncertain data preserved — B verbatim legacy literal and duplicate old records retained inactive/unknown; unsupported calendar stays explicit review.
66. Existing basket behavior stays green — R full grocery suite and preparation-aware tests.
67. Existing restrictions stay green — R full recipe-restriction/ingredient/plan-safety suites.
68. Existing household scaling stays green — R quantity and metadata suites; B current batch/shortfall engine.
69. Existing recipe metadata stays green — R identity/nutrition/video authority tests; prepared nutrient rows use canonical food plus explicit preparation.
70. Search-only changes no calendar — R search integration guard disables generation; G explicit written-source confirmation preserves schedule. Browser evidence pending.

## Remaining release evidence and limits

- No retailer pricing adapter/provenanced local basket quotes exist. Current UI correctly says Not available; no live store/checkout total, cheapest recommendation or monetary savings claimed. Product subtotal excludes taxes, delivery, membership and fulfillment fees. Those totals require real adapter evidence.
- No reliable nutrient rows for many records. Manual targets never change; unknown per-serving nutrition blocks nutrient-preserving replacement rather than inventing macros. Optimization is deliberately conservative and may return no-op.
- Catalog sources are archived only after explicit confirmation of the exact existing written recipe; missing explicit selected IDs never title-fallback. Unknown recipe yield/quantity/period remains review.
- Pantry inventory remains the user's measured string entries, with canonical dimensional/preparation identity. Projection does not physically deduct stock. No automatic discard, expiry or leftover creation occurs.
- Optional source-validated batching covers actual existing slots, not invented surplus or a cooking-completion claim. Unknown/legacy batching metadata is not automatically promoted.
- New optimization endpoint has verified-session premium guard, owner-only row access, request whitelist, server recomputation, full saved-row fingerprint and CAS. Positive entitlement/account-switching/write contention evidence requires the independent authorized browser/database fixture; this session performed anonymous denial only.
- General legacy account preference saves still use last-writer-wins outside this narrow CAS endpoint. No claim this batch closes that wider concurrency issue.
- New CSS has constrained grids, 48px controls and visible focus. No authenticated 320/360/375/390/414/430/tablet/desktop or assistive-technology journey was run here. Build/test success is not layout acceptance.
- No physical database migration/cleanup/backup/account/payment/GPS mutation, provider setup, dependency change or deployment occurred. Additive nullable account-JSON properties only. Earlier security/toolchain, baseline account access and wider Launch Bible gates remain separate.
