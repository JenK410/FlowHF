# Security / Privacy bounded source repair V1

Frozen candidate security-privacy-source-v1-20260918. Coordinating-session authorization only for confirmed analysis, verified-access failure handling, caching and device-clearing dependencies. No production security clearance or deployment claimed.

## Fixed roots

- Analysis accepted nonarray/unbounded media and leaked caught error messages. Central reader now bounds actual streamed request bytes (meal 2 MiB, kitchen 12 MiB), checks declared body size, JSON object/array shape, one meal/up to eight kitchen images, per-image 2 MiB encoded size, strict base64 and declared MIME signature. These limits are encoded/request bytes, not decoded-image memory limits or complete image decoding. Malformed requests fail before model calls. Analysis success/errors consistently use private/no-store; unexpected errors become safe retryable 502 responses.
- Shared access did not reject stale expected-account hints and D1 exceptions could escape. Verified provider identity remains authority; hints only deny mismatches with 409 and never grant access. Wrapper catches storage failures with private retryable 503. Existing owner/grant/payment logic and authenticated meal-photo wrapper unchanged.
- Service worker cached arbitrary same-origin asset destinations and deleted unrelated cache namespaces. Cache version v4 only caches named public manifest/icons with no query, successful nonopaque/nonprivate responses. APIs and arbitrary/user-media assets are excluded. Old-cache cleanup only touches flowhf- names; offline navigation reads only its named shell cache and returns recoverable 503 if absent.
- Device-clear confirmation overstated removal. Shared helper removes current account legacy state, unsigned legacy state, pending signup draft and FlowHF-prefixed offline caches; does not remove other account legacy keys, auth session, downloads or server data. Failures show retry rather than success. Reload/unmount closes temporary preview pools already implemented.
- All three kitchen/meal photo entry points now disclose OpenRouter/model-provider transmission before input, provider-policy retention and confirmation of saved entries. Privacy notice distinguishes browser-only body previews from analysis requests. No provider deletion/retention guarantee invented.

## Evidence

Final serialized npm test session77742 EXIT0: TypeScript/build successful; 496/496 tests, zero failed/cancelled/skipped. Adds17 tests:14 executable isolated helper/stream/actual compiled handler/fake storage/SW VM behaviors, three source integration guards. Actual server modules transpiled with synthetic identity/D1/provider fixtures; no real accounts, keys, DB or network. Tests exercise anonymous denial, stale CID before storage, unpaid403, simulated D1 outage, malformed analysis before provider, safe provider failure, streamed/declaration/image bounds, invalid signatures, no-store, exact device scope, SW exclusion/namespace cleanup/offline fallback. These are not authenticated production API or device-browser proof. Earlier fixture expected402 incorrectly; corrected to existing actual403 premium contract. Earlier TypeScript optional union required non-null kitchen branch after validated reader.

## Remaining

Fresh npm advisory unavailable: sandbox endpoint failed and escalated npm audit rejected by auto-review due dependency metadata disclosure to npm registry without explicit user approval. No retry, alternative disclosure or dependency changes. Installed versions/omit-dev/tree are not security clearance.

Actual provider retention, provider contract, image-decoder/pixel-resource validation, provider-output schema/nutrition verification, live D1/provider outages, multi-tab device clearing, installed-SW upgrade and offline/native browser behavior require further release verification. Existing import DNS/SSRF, stores/GPS, admin endpoint robustness and dependency upgrades explicitly excluded from this batch pending exact scope. UI disclosure presence is source-tested, not screen-reader/mobile acceptance. Larger client chunk build warning remains; no performance clearance. No schema/migration, real data/account/payment, secrets/config, SDK/dependency, unrelated feature or deployment changes. No new defect IDs assigned.

Supabase skill security checklist informed verified-identity review; Supabase SDK/auth provider semantics unchanged.

## SHA256

| File | Hash |
| --- | --- |
| lib/media-request.mjs | 6240253AB5D8BE7450EC4D28D434855728CCF84E99EB110E3F99013FDDBE027D |
| lib/device-privacy.mjs | 2062A95753130A725882F012BD83CC75CBDD275666A49617F7E3BACAACF6801B |
| lib/entitlement-server.ts | CA474C450F494E3042FA288E7D885442931F3D5C3A56A486DA5BD7C95B753C4F |
| app/api/kitchen/analyze/route.ts | A2686496DE1724F281757397E07E0D81C236DD8BD7CF2E304302E1E206767873 |
| app/api/meals/analyze/route.ts | BDD99CC3A56B242BAA6C00BEF8AF92C6D3C5AB383EA4EBD7A4F24B8E7F171815 |
| public/sw.js | 320E23872FA211011C8AC1BDBE34FB4A9D8FD96148839AF96A9C23A4300904BE |
| app/page.tsx | 539799E87F9158F5ECED9D30B5D42AF5A59EE36DB5034AD94131F90A9BD75206 |
| app/privacy/page.tsx | E6960BBE1503F249E1BCEC9DD588FCEBF38BD24C35F09DAB69EDA6343B3EA5ED |
| tests/security-privacy.test.mjs | C3AD998A6014457B1263E66A46594DAF65946A303E20AB969709B93384C55EC3 |

Shared page/entitlement/SW snapshots supersede historical snapshots only; all prior regression suites remain green.
