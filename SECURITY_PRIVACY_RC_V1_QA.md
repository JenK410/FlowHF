# Security / Privacy RC V1

Candidate: **security-privacy-rc-v1-20260918**. Source snapshot frozen, **NOT release-ready or deployed**. Supersedes bounded security-privacy-source-v1-20260918 only where listed. Existing defect IDs unchanged; remaining findings are ledger findings, not newly assigned IDs.

## Fixed / Improved

Previous bounded repairs remain: actual streamed input caps, declared size/strict data URL/signature checks, private/no-store analysis responses, safe retry errors, verified expected-CID rejection and storage-outage handling, explicit public SW allowlist/owned cache cleanup/offline named cache, provider disclosures and exact device-clearing helper.

Completed RC dependencies:

- Provider envelopes are limited to 128 KiB actual streamed bytes; content to 64 KiB. JSON result must be a plain object. Recursive security-key/depth/nonfinite checks precede interpretation. Meal results require typed bounded nonempty name/ingredients, yield, confidence, finite nutrition and plausible macro-calorie reconciliation. Unknown or negative macros no longer silently become zero. Kitchen results require bounded typed photos/items/notes, confidence/partial states, valid unique photo indices, bounded strings, stable exact duplicate handling. Only allowlisted result fields survive; entitlement/private extras cannot establish authority.
- Existing authenticated meal-photo wrapper was already correct: Meals-local fetch adds expected owner and delegates premiumFetch bearer/refresh/identity checks. Supervisor's missing-bearer premise is explicitly **disproved**, not claimed repaired. Added component-lifetime capture invalidates stale draft updates on unmount/account epoch remount. Existing centralized owner setter continues guarding persistent state.
- Native confirmation identifies external provider transmission and Cancel stops preparation/request. All three actual upload/scan entry points disclose processing before the action. Only selected images plus constant task prompt/model controls leave for AI: no profile/health/history/preferences/billing/grants. Body preview files remain memory-only, not this analysis service.
- Device clearing now enumerates FlowHF-prefixed local/session keys (including other accounts' local copies), legacy flow-fitness and FlowHF caches. Supabase sign-in storage and unrelated app keys remain. Before async clearing, root closes current save queue/owner epoch, clears private in-memory snapshot and unmounts previews. Server data is not deleted or reset. Already dispatched legitimate writes may still finish server-side; no retroactive transaction cancellation promised. Failure is explicit, not false success.
- Auth diagnostics retain safe category/status/code/name but no upstream error.message. Analysis routes log no input/output/key/body. Provider text renders through React escaping, not raw HTML.

Limits are encoded/request bytes, not comprehensive decoder/pixel-memory validation. Provider estimates are not verified laboratory nutrition; user confirmation is still required. Missing/invalid response fails with retry rather than invented output.

## Test Results / Regression Tests

Final serialized npm test **85914 EXIT 0**: TypeScript/build green; **515/515**, zero failures/cancellations/skips. Focused **63ffa6 EXIT 0: 36/36**. Diff **223518 EXIT 0**. Source changed only between completed gates.

Across this security work:36 added tests over Accessibility479 baseline, **30 isolated executable behaviors + six source guards/scans**. RC supplement adds19 (16 executable, three guards/scans) over bounded496 baseline. Actual source functions/handlers are transpiled with synthetic identity/storage/provider mocks; no real Supabase/D1/provider access. AST-extracted actual actions exercise Cancel and stale scan response, while VM executes actual SW handlers. Existing Account/Money/Food/Training/Progress/LifeHappened/Savings/Accessibility suites included. This is not515 production journeys or36 authenticated live requests.

## Sensitive route inventory

All user authority below derives from server provider-verified bearer identity, never body owner. Expected CID is a denial hint, not authority. No cookie-only authorization introduced.

| Route | Auth / owner / expected CID | Premium | External service | Input cap / mutation / CAS | Cache |
| --- | --- | --- | --- | --- | --- |
| account/state GET | verified user; authUserId row; hint checked | No | Supabase only for owned legacy import | No body; one-time import raw-row CAS, read otherwise | private/no-store |
| account/state PUT | same | No | None | 2 MiB post-read validation; bounded tree; owned revision CAS | private/no-store |
| workouts/adapt POST | shared auth/owner/hint + specialized owner | Yes | None, rule-based | 2048 post-read bytes; action/id/fingerprint; preview or one-workout CAS | private/no-store |
| meals/optimize POST | same | Yes | None, rule-based | 2048 post-read bytes; action/fingerprint; selected schedule CAS | private/no-store |
| meals/analyze POST | shared auth/hint before media | Yes | OpenRouter/model | 2 MiB streamed body/image encoded cap; one image; response128 KiB; no account mutation | private/no-store |
| kitchen/analyze POST | same | Yes | OpenRouter/model | 12 MiB streamed body, 8 images, each2 MiB encoded; response128 KiB; no account mutation | private/no-store |
| recipes/search GET | shared auth/hint, restriction state owned | Yes | Recipe/video APIs | Query not explicitly length-capped; provider responses not stream-capped; nonmutating | private/no-store |
| recipes/import POST | shared auth/hint; safety validates owned rules | Yes | User URL/oEmbed | Request/upstream not truly bounded; redirect:error for direct HTML; no auto-save; URL/DNS gaps below | private/no-store |
| grocery/stores GET | shared auth/hint | Yes | Places/OSM | Numeric range but missing coerces zero; no request/body mutation; live responses not stream-capped | success private max-age300; errors missing explicit cache directive |
| billing/checkout POST | billingIdentity through shared verification/hint | Free can upgrade | Stripe | 512 post-read bytes, exact action; owned initiation nonentitling; no frontend success grant | private/no-store |
| billing/entitlement GET | same, owner-bound grants/rows | No | No immediate Stripe lookup, webhook records | No body; no preference-based access | private/no-store |
| billing/receipt GET | same, owned customer/sub/mode binding | No | Stripe | Checkout ID pattern/length; read-only; success URL not authority | private/no-store |
| billing/portal POST | same, owned unique mode/customer | No | Stripe | Reject any nonempty body after read; no explicit streamed cap; hosted URL allowlist | private/no-store |
| billing/webhook POST + test | No user bearer; provider signature independently required | N/A | Stripe fresh reconciliation | 256 KiB post-read; signature before mutation; mode-bound atomic claim+row CAS | private/no-store |
| admin/access-grants POST/DELETE | verified user + server owner predicate; not client claims | Owner only | Supabase identity | No bounded body; typed cast not runtime validation; targeted owner grant mutation; early errors/outages gaps below | success private/no-store, early errors lack explicit directive |

Post-read caps are not equivalent to streaming allocation caps. No claim these other endpoints have been fully hardened; confirmed analysis endpoints have actual streamed caps. TEST/LIVE separation, signed events, QA vs qa_payment and ordinary-free denial preserved.

## Sensitive local state inventory / privacy

| Data | Location / owner scope | Required persistence / clear behavior |
| --- | --- | --- |
| account/preferences/plans, onboarding draft, progress notes/feelings/health guidance | D1 account-owned preferencesJson; owner/epoch React snapshot | Permanent server persistence; clear device keeps server and blanks memory before reload |
| legacy saved account state | localStorage flowhf:user:<CID>, flowhf:guest, flow-fitness, read only during signup legacy path | Not current authenticated authority; clear removes all FlowHF namespaced copies on browser |
| pending signup legacy draft | flowhf:pending-signup, pendingEmail-tagged JSON | Current source writes but has no consuming read; retained legacy behavior, clear removes it |
| pending autosave/conflict/reconciliation | in-memory CID/epoch queue and base/local/remote snapshots | Session-only by design; clear closes queue, removes snapshots; no durable offline guarantee |
| private conflict export | explicit downloaded user file | User-selected external browser download; clear cannot remove downloaded files, disclosed |
| kitchen photo files, body photo/video files, blob previews | component memory + URL pool, epoch-keyed app remount | Not persisted by FlowHF; pool revokes on unmount/clear; underlying user gallery files not deleted |
| mealPhoto base64 + analysis draft | Meals component memory | User-confirmed meal inventory/log goes server; unconfirmed image/result unmounts on clear/switch |
| cached public shell/icons | CacheStorage flowhf-shell-v4 + prior FlowHF names | Offline public shell only; clear/prefix cleanup; APIs excluded |
| sessionStorage/IndexedDB | No existing private sessionStorage writers or IndexedDB usage found in app/lib/public | Clear helper also removes FlowHF namespaced session keys defensively; no fabricated DB inventory |
| auth access/refresh session | Supabase SDK auth storage, not account preference authority | Sign-in deliberately preserved by clear-device; tokens never included in account JSON/provider content |

All AI payload fields are explicit model/models/messages/max_tokens. Content is one constant task text plus selected image_url entries. Unrelated input fields are omitted; unsafe keys rejected. Provider-returned fields cannot authorize, update targets automatically or write account rows. Search/import/store services are external too but not AI; remaining request handling below is not silently promoted to safe.

## Logging / secret / bypass scan

Searched production app/lib/worker logging, token/key references, raw HTML, provider requests, global bypass flags and test imports; no source wholesale private-body/header logging found. Removed Supabase error.message diagnostics. Only fixed account failure messages and safe auth categories remain. Literal scan covers private-shaped Stripe LIVE/TEST restricted/secret, webhook, OpenRouter, Supabase secret keys and JWT service_role; reports file path only, never prints potential credentials. Test scans app/lib/worker and built browser JS; **20 browser JS files** in current output. No matches; no harness imports/registration or SKIP_AUTH/allow-all flag found. Environment files, secrets, dashboard keys and production runtime bindings were **not inspected**. These heuristic/source findings are not credential-rotation or full penetration-test proof. Public/publishable key names are not private keys. Existing client owner-email predicate only controls private asymmetry accommodation UI, not server entitlement; verified server owner remains authority.

## Parser / accepted-but-unqualified inventory

Known account tree gate rejects unsafe keys, nonfinite values, depth>32, nonplain objects and oversized JSON. Existing history preserves unknown legacy/partial/future-timestamp records into review, excludes them from calculations, resolves duplicate qualified IDs deterministically and preserves conflicting duplicates for review. Existing quantity/yield/unit/Savings provenance rules keep uncertain inputs nonauthoritative. RC tests explicitly exercise these plus external nested/prototype/nonfinite shapes. Current provider results reject invalid nesting/strings/counts/confidence/photos rather than React object-render failures. Unknown result fields are discarded, not authority. Recipe import's recursive JSON-LD helpers and unbounded fetch remain separately flagged; no claim every parser anywhere is proven safe. Food restrictions and unknown-mobility/pain locks remain regression-green.

## Dependency / local Vinext inspection

**Fresh package-audit evidence: BLOCKED by tool/permission authorization. No new audit result was obtained. Previous residual dependency evidence remains stale and cannot be promoted to current PASS.** Default npm audit endpoint failed; escalation rejected dependency metadata disclosure to npm registry without explicit approval. No retry/alternate registry/connector/workaround; no claim current residual count is12 or clean.

Lockfile SHA256 recorded below, unchanged. Local installed files: vinext1.0.0-beta.2, image-size2.0.2, Vite8.0.16, supabase-js2.112.3, cloudflare-vite1.37.1, wrangler4.92.0, miniflare4.20260515.0, sharp0.34.5, undici7.24.8, ws8.18.0. Versions/tree are not current advisory evidence.

Vinext local installed `dist/server/metadata-route-build-data.js` imports imageSize from declared dependency image-size2.0.2; line31 invokes it on a buffer read from repository metadata route file (build manifest path, app-rsc-manifest import). Installed parser implementations exist at node_modules/image-size/dist/index.mjs and types/*.mjs. **This installed beta.2 uses an explicit dependency import, not the hypothetical upgraded beta.10 vendored blind spot.** No parser copy identified inside inspected Vinext JS beyond that import/call. Current app has no static metadata image route files found; public icons referenced by layout are not that parser path. FlowHF photo routes send bytes externally, do not call local imageSize. worker image optimizer delegates Cloudflare IMAGES transform, no imageSize call in inspected implementation.

Final **74 built server JS files** searched for image-size/readMetadataImageDimensions/Invalid JPG/Unsupported file type: zero hits. No current user-byte route to this parser found. Overall reachability classified **UNCERTAIN** for full toolchain/runtime deployment, rather than asserting exhaustive unreachable from marker scan alone; **ACCEPTANCE-BLOCKER** until exact deployed artifact/reachability and current vulnerability evidence are verified. Repo-controlled metadata build path is known; marker absence is not vulnerability clearance. No dependency/package/lockfile upgrade/removal occurred.

## Required 59-condition map

Evidence levels: isolated executable behavior (B), source guard/scan (G), pending real acceptance (A). Conditions are not59 separately executed browser tests.

| Conditions | Evidence and limitation |
| --- | --- |
| 1–2 disclosure/cancel | G all3entrypoints; B actual extracted kitchen/meal cancellation stops preparation/transmission; A actual browser dialogs/assistive discovery |
| 3–5 allowlist/unrelated state/health | B actual compiled both routes receive extra private account/input fields, outbound captures exclude them; static task text only |
| 6–8 rejection/error | B streamed/declared/image limits, malformed JSON/shape/signature, safe provider exceptions and private response categories |
| 9–10 no authority/raw HTML | B decoded field allowlist and React escaping; G handlers have no account mutation dependency, draft confirmation path retained |
| 11–13 meal auth/bearer/CID | B shared actual compiled anonymous/unpaid/mismatch denial + actual routes return denial before provider; G existing local bearer wrapper; A real tokens |
| 14 stale A | B actual extracted scan response after lifetime closure ignored; existing owner-frame isolation suite; G epoch-keyed remount; A real A/B tabs/devices |
| 15 meal minimization | B outbound capture includes only constant text/photo/model controls |
| 16–19 no private API caching | B actual SW handler excludes account/billing/analysis/admin/workout APIs; G generic /api exclusion |
| 20 intended static | B public icon caches successfully; private/no-store response does not |
| 21–22 owned cleanup | B actual activation namespace test, unrelated cache remains |
| 23–25 local/session/cache clear | B enumeration removes current/other FlowHF drafts but preserves auth/unrelated names; owned cache helper test; no IndexedDB writers found |
| 26–27 memory/epoch | G clear invalidates beginAccount/queue and snapshot before await; B existing frame/queue/lifetime invalidation; A actual browser queue/media cleanup |
| 28–29 server/unrelated intact | B fake storage/cache scope; G clear has no server transport/signout/deletion |
| 30–31 bad JSON | B input parser rejects malformed/oversized before actual provider calls; no route persistence dependency |
| 32–33 prototype/nonfinite | B media/account security tree tests + existing numeric validations; bad values never silently zeroed as valid output |
| 34–35 unknown/duplicate | B review-only history and typed kitchen deterministic duplicates; existing history suite |
| 36–38 ownership/metadata/flags | B existing exact owner/revision SQLite and billing authority tests, captured verified identity; no client claims authority |
| 39 ordinary admin grant | B actual compiled admin POST/DELETE rejects ordinary identity with forged metadata/body before storage; A real auth/admin endpoint |
| 40 private progress/account | Existing owner-isolation/history/revision behavior + G server row binding; A real D1/A/B restoration |
| 41–43 logging | G full production logging inventory, no raw error.message/headers/provider body logged |
| 44 browser secret | G heuristic literal/JWT role scan current source/build; A actual production bindings/build pipeline exposure verification |
| 45 harness/bypass | G production import/flag scan; test helpers isolated to tests |
| 46–53 prior suites | All existing suites included515/515; no production acceptance substitution |
| 54 lockfile | SHA256 below; unchanged locally |
| 55–56 audit | Explicit blocked/stale status above; **NOT PASS** |
| 57–58 Vinext | Local paths/versions/import/call/built-marker inspection above; UNCERTAIN acceptance/security evidence blocker |
| 59 dependency immutability | No dependency operations/writes in batch; exact lockfile hash unchanged |

## Remaining — RC classification

| Classification | Exact blocker / disposition |
| --- | --- |
| **RC-BLOCKER** | Recipe import arbitrary URL trust boundary: deny misses0.0.0.0/CGNAT/trailing-dot localhost; DNS-rebinding/private-resolution protections absent, userinfo/nonstandard ports accepted, suffix platform mismatch. Existing redirect:error mitigates direct redirects but does not solve origin/DNS. Needs approved URL/egress strategy and isolated request tests; no exploit or private network probe run. |
| **RC-BLOCKER** | Import request and upstream response reading unbounded before slice, recursive JSON-LD depth unbounded, raw caught Error.message exposed. Also account/adapt/optimize/checkout/webhook have post-read caps, portal/admin no actual stream cap; abuse-resistance limits need targeted approved hardening, not cosmetic cap claims. No silent release clearance. |
| **ACCEPTANCE-BLOCKER** | Fresh dependency advisories denied; no current database report. Local image-size reachability UNCERTAIN; deployed artifact/toolchain evidence not exhaustive. No upgrades authorized. |
| **ACCEPTANCE-BLOCKER** | Real Supabase/D1 owner isolation/CAS, expired sessions, live positive paid/QA authorization and real TEST Stripe lifecycle not run in source session. |
| **ACCEPTANCE-BLOCKER** | Browser SW upgrade/offline/public-shell behavior, actual clear/unmount/revoke across tabs, install, mobile/keyboard/screen-reader geometry and confirmations unverified. |
| **ACCEPTANCE-BLOCKER** | Real provider request/retention contract/output quality not inspected. Disclosure is truthful but not assurance of contractual retention/deletion settings. Model decoding/pixel resources remain provider/environment dependent. |
| **ACCEPTANCE-BLOCKER** | Admin verifier/DB exceptions lack route catch and early errors lack explicit private headers; malformed/null/wrongtyped bodies can throw. Owner-only authorization is source-tested but real controlled failure behavior needs targeted repair/acceptance before infrastructure signoff. |
| **POST-RC / NON-BLOCKING security finding** | Store missing/blank latitude/longitude convert to0; location accuracy and truthful errors need targeted product repair. No GPS/provider request run; no security bypass found. Store provider outputs client decoder rejects malformed; server bounds/consistent private errors still require review. This is not a product launch acceptance pass. |
| **POST-RC / NON-BLOCKING** | Existing pending-signup key has no current consuming read, namespace clearing covers it; no new persistence redesign. Larger client chunk build warning remains; lazy-load/performance improvement not this security batch. |

No cross-user/privilege/secret exposure was demonstrated in reviewed repaired source, but absence of an observed path is not whole-system proof. With RC/acceptance blockers, **NO DEPLOY** and **NO RELEASE-READY claim**. Next phase only targeted already-repaired-path environment acceptance or explicitly scoped blocker remediation, not a broad feature batch.

## Database / Mobile / confirmation

No DB/schema/migration, real account, payment, secret/runtime configuration, dependency or deployment mutation occurred. Existing legitimate data preserved. Testing used ephemeral/synthetic fixtures only. Mobile source regressions remain green, actual viewport tests remain coordinator browser scope. Supabase skill informed verified identity/logging security review; OpenRouter project skill informed server-key/untrusted-response boundary. No SDK migration or skill example installation applied.

## Source / lockfile SHA256

| File | Hash |
| --- | --- |
| package-lock.json | 2AABBEEAD4FFFB47B429AFC37A635951A53DA6370B9B7D56BE4DD602D20E8F38 |
| app/page.tsx | C53B6CA6AC8328B747E9F6E6A2DB69BE60D1A2B7E0ED632D30ABD6643BE6D5AA |
| lib/media-request.mjs | BDBAA714D3DA141C871DE1F166ED446EBC1727F2F1672A943F6894555D76064B |
| lib/media-results.mjs | 9BC07600EADAC3830B59AACEAB83AB4106E8904001A38B76FB2D0F3FD1A383DF |
| lib/media-lifetime.mjs | CD6170F3DEECF77BAEEC1D710A0E75CCF86CF771E2D85DF4FA565A4A485EB10B |
| lib/device-privacy.mjs | 6E568E87D697CC0F4DF672BAD1CC99ADBEABA6FB10FA0E54DD86017DA6EBC2D8 |
| lib/entitlement-server.ts | CA474C450F494E3042FA288E7D885442931F3D5C3A56A486DA5BD7C95B753C4F |
| lib/supabase-auth-server.ts | C66154155CAB79FCCB9196083C4D8CA291E910C71FF602A63901EAB46EE48914 |
| app/api/kitchen/analyze/route.ts | 16A7D241A8FCB1826E22AFD83D44023C524283AF892212B02A224CC89A860CC5 |
| app/api/meals/analyze/route.ts | 593883A9CF3FFE23DCF7E6AD70FFBA46E0587ED838E8D5285C2AA6F9CB809E05 |
| public/sw.js | 320E23872FA211011C8AC1BDBE34FB4A9D8FD96148839AF96A9C23A4300904BE |
| app/privacy/page.tsx | E6960BBE1503F249E1BCEC9DD588FCEBF38BD24C35F09DAB69EDA6343B3EA5ED |
| tests/security-privacy.test.mjs | 40C0DD37C3F5A650850B7CBFD53250EFCBEBBEF7ED5123E63B24A4F473BFFD6D |
| tests/security-privacy-rc.test.mjs | BE4B91106091A6551563BC0BC3B7296B3563DBDC26643B5CC6522B02D5800252 |
