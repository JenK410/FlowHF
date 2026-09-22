# Account Revision / Serialized Owner Save V1

Frozen source candidate: account-revision-v1-20260918. Primary V109-042; downstream preservation dependencies V109-036/038/039 retain their separate mappings. No new defect ID or production closure.

Final serialized npm test89237 EXIT0: TypeScript and production build passed, 458/458 tests, zero failures/skips. Adds 48 tests: 47 executable domain/queue/ephemeral SQLite behaviors and one integration source guard. The previous account API inspection guard now asserts revision-bearing queue transport, not a removed literal request. Earlier full gate18416 passed455/455; gate94841 failed two outdated source literals, not executable CAS behavior. First focused queue tests exposed asynchronous crypto assertions running too soon; assertions now wait for bounded queue settlement rather than assuming one event-loop tick completes hashing.

## Root cause and exact repair

Generic PUT previously unconditionally updated preferencesJson by profile ID. Browser debounce cancelled only unstarted timers, not dispatched writes. GET legacy import observed empty state then unconditionally wrote, allowing another initializer to be overwritten. Bootstrap also classified a valid unknown-only server snapshot as empty by answer content.

Revision is SHA-256 of [verified CID, exact stored preferencesJson string or null]. Every GET returns owner, revision and state. Generic PUT requires the hydrated revision, rejects a mismatch with409, and performs one atomic SQL UPDATE WHERE profile ID AND verified auth_user_id AND preferences_json IS original RETURNING id. A concurrent change between read and update also returns409. Raw bytes cover all unknown/review/preference state, not independent feature domains. Content hashes are not entitlement capabilities or speculative local counters; identical stored bytes may retain an identical revision.

Legacy import uses the same original/null CAS. If another initializer wins, GET re-reads authoritative data, reports stale-import-rejected and never adopts the old candidate. Successful import stores server-created provenance, preserved by later PUTs; imported client entitlement flags cannot create server billing/grant authority. Any valid non-null server snapshot is preserved, including unknown-only state; malformed saved roots remain recoverable load errors, not defaults.

Each captured owner/epoch gets one queue. One request may be in flight; newer unsent whole snapshots coalesce to the latest local intent, then dispatch after acceptance with the returned server revision. Accepted responses never replace newer local UI state. Logout/switch/fresh epoch closes and aborts the old queue; network/malformed responses retain pending intent without advancing revision or claiming Saved. Already-dispatched valid A requests might finish on A before logout propagation; they cannot write B, and no old queue is restamped or retried as B.

409 pauses writes, preserves local/base separately, and fetches exact current owner state. Explicit replay is limited to existing understood primitive fields (name, goal, activity, experience, session length, days, goal style, anatomy choice), only when the remote field still equals the local basis. Any other changed field, deletion, array, plan/history/unknown-field change or same-field collision blocks replay. No arbitrary JSON merge. Latest server state and local edits are viewable separately. Complex conflicts require manual reconciliation; an explicit private-copy action saves both representations to the user's device, with sensitive-data warning and no automatic upload/import. In-memory pending/conflict state is session-only, not durable offline/cross-device sync; the UI explains backup before refresh/sign-out.

## Required executable matrix

B = executable synthetic domain/queue behavior. SQL = actual shared account CAS statement against existing schema migrations in in-memory SQLite. G = source wiring assertion, not an authenticated endpoint/browser assertion. SQLite migration loading is ephemeral and is NOT a production migration. The save harness exercises hash checks and SQL, not the full authenticated route/provider or all server history validators (those retain independent existing regressions).

1. N against N succeeds — SQL.
2. Response revision hashes accepted bytes — B/SQL.
3. N against changed N+1 conflicts — B/SQL.
4. Stale write leaves bytes unchanged — SQL.
5. Wrong verified owner cannot update — SQL.
6. Body owner cannot override — B/SQL plus G existing verified identity route.
7. A then B serial order — B.
8. Slow first completion cannot replace newer intent — B.
9. Latest same-epoch intent retained — B, unsent snapshots coalesce.
10. Logout aborts/invalidates queue — B.
11. A queue cannot save under B — B.
12. Fresh same-CID epoch cannot reuse queue — B.
13. Workout whole-blob CAS changes revision — SQL compatible existing predicate, not actual authenticated adapt request.
14. Older generic snapshot conflicts — SQL.
15. Protected workout survives — SQL.
16. Savings whole-blob CAS has same protection — SQL compatible predicate, not authenticated optimizer request.
17. Newer Progress records survive — SQL.
18. Review/quarantine literals survive — SQL.
19.409 refreshes authority — B queue refresh.
20. Local intent separately retained — B.
21. No automatic local-wins — B.
22. No silent server-wins discard — B.
23. Explicit nonconflicting primitive replay — B refreshed revision and remote unrelated field retained.
24. Complex arrays never blindly merged — B.
25. Unresolved conflict cannot report Saved — B.
26. Null import succeeds once — SQL.
27. Concurrent initializer blocks stale import — SQL.
28. Intervening initialization blocks observed-empty import — SQL.
29. Completed non-null import cannot repeat null CAS — SQL/G actual GET only imports absent authoritative state.
30. Imported subscription flags are stripped — B existing persistedAccountState; actual grant/billing authority unchanged, existing Money regressions continue.
31. Unknown imported legitimate fields retained — B.
32. Transport failure retains pending — B.
33. Failure does not advance revision — B.
34. Same-owner explicit retry recovers — B.
35. Retry after switch refused — B.
36. Malformed server response cannot report Saved — B.
37. Food literals preserved by current-base preference edit — SQL.
38. Training literals preserved — SQL.
39. Progress literals preserved — SQL.
40. Adaptation events preserved — SQL.
41. Savings literals preserved — SQL.
42. Billing table unchanged — SQL, no Stripe behavior edit.
43. Legacy review literals preserved — SQL.
44. Manual targets unchanged unless explicitly edited — SQL.

Extra executable regressions: normalized local comparison basis permits narrow replay without treating client defaults as server authority; identical successful state still drains queued newer edit; same-field conflict/deletion refuses replay. G checks revision hydrate/transport, verified identity, atomic mutation/import, explicit review and no answer-content emptiness heuristic.

## Database, security and remaining acceptance

No schema migration, provider setup, production data/account change, dependency/payment change, deployment, browser sign-in or real D1 query performed. No shared password, QA bypass, imported privilege or broad JSON merge. GET failure logging no longer prints error objects potentially containing saved/provider data. VerifiedUser authentication remains unchanged; full Supabase skill and current getUser documentation guided identity verification. Changelog markdown fetch was unsupported; no Supabase SDK or schema feature was changed.

Authenticated D1 request testing, concurrent tabs/devices, real specialized endpoint versus generic-save races, refresh/logout/login/offline browser behavior, keyboard/screen-reader/viewport review and private-copy browser interaction remain release checks. D1's supported RETURNING/atomic single-statement behavior must be verified in the actual environment; local proof uses SQLite only. Complex conflict manual reconstruction/import UI is not implemented; neither representation is auto-merged, and a device copy is optional. Durable offline draft recovery is not claimed. Broader security/privacy/dependency and real TEST Stripe gates remain open. Existing >500kB client chunk warning persists. This is source evidence, not production acceptance.

## Frozen SHA-256

app/page.tsx: DF53362CE6A2097B5C4A47C96E94E12BB3A30C43625D07C3BA7FC91722AA106E
app/api/account/state/route.ts: 92950FE96919F92A8E8F057361EA44CB385FC29CBF93F60CE42EBFB439FD5B83
lib/account-revision.mjs: AA0A78C72B0EBB557477CF75A1A85DE6DFE16DA53CB851E4FDB893E8CEB3B644
tests/account-revision.test.mjs: 7374457DF9002A47150B489D0C8622331FDE1C2805C3DB2F9B18A21748A116C8
tests/account-state-inspection.test.mjs: 26BCA14FAFAC09DA551CBBB2A65B84FCAEA77EA2D8401B33DF7949C2738D0C8C

git diff --check c24263 EXIT0 (existing line-ending warnings). Shared page hash supersedes Money/Savings page hashes; their frozen evidence describes earlier candidates, not this later combined page.

## Test-only 52-condition evidence supplement

Supplement candidate: account-revision-evidence-52-20260918. No product code or frozen product hash changed. Focused151e1a EXIT0: account revision file52/52; this number is coincidental, not proof of52 authenticated journeys. Adds four executable checks, with one also asserting route validation wiring. Full serialized npm test57507 EXIT0: TypeScript/build passed,462/462, zero failures/skips. Diff0975c3 EXIT0; existing line-ending/build-size/SQLite experimental warnings remain.

Supplement tests cover missing/malformed revision values through actual validAccountRevision plus source409 wiring; newer adaptation overlay committed before stale generic SQL save; forged imported identity/premium/admin/QA fields projected to verified fake identity and denied by actual serverAccessFromRecords with no server grants; two actual SQLite owner rows under stale/wrong-owner SQL predicates. The last test confirms both byte snapshots remain isolated and revision hashes differ by owner even for identical raw content. Imported arbitrary flags remain literal where preservation requires, but are never passed as server grants. This is NOT an authenticated administrator endpoint or real provider test.

The repeated52 list maps to original44 evidence as follows (new requirement → original numbered scenario):

- 2→1, 3→2, 4→3, 5→4, 6→5, 7→6.
- 9→13, 10→14, 11→15, 12→16, 13→42, 14→17.
- 16→7, 17→8, 18→9, 19→10, 20→11, 21→12.
- 22→19, 23→20, 24→21, 25→22, 26→23, 27→24, 28→25.
- 29→26, 30→27, 31→28, 32→29, 34→31.
- 35→33, 36→32, 37→34, 38→35, 39→36.
- 40→37, 41→38, 42→39, 43→40, 44→41, 45→43, 46→44, 47→42.
- 48/50/51/52: existing account-frame executable late-A snapshot/function, expected-CID identity matcher, owner/epoch setter, and identical-preference isolated-owner regressions remain green in462 suite. Server expected-CID route wiring is source evidence, not an authenticated request.
- 8/15/33/49: strengthened by the four supplement checks described above;33 also retains original30 and existing Money/account-frame authority regressions.
- 1: GET's actual revision field is traced in source to accountRevision and validated envelope hydration. Actual authenticated GET revision-return evidence remains pending. No simulated authenticated GET is claimed.

Current test-file SHA256: tests/account-revision.test.mjs = 48B6CF7662C44D212452CA59732077E0A8D845B81A88C10CB82FAAD17E40C22F. This supersedes only the earlier test-file hash. All four product/inspection hashes above remain unchanged. No database/schema/payment/configuration/dependency/deployment changes. Remaining real D1/device/browser/provider limitations above still apply; this supplement is not a new product version or production closure.
