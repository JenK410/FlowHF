# Production External Provider Acceptance V1

## Scope

- Production UI: `https://flowhf.com/`
- Account: `qa-payment-01@flowhf.com`
- Date: 2026-09-23 (America/Chicago)
- No image was uploaded or transmitted during the live browser portion. No provider result was saved.

## Live browser evidence

Opening `Meal Plan` → `Add my meal` exposed a file control named `Scan a meal photo` with the disclosure:

> Scanning sends this photo to OpenRouter and its model provider. Their retention policies apply. Avoid sensitive information; review estimates before saving.

The same surface stated that the estimate is editable and that the user should correct ingredients and amounts. Closing the logger before selecting a file removed the entire analysis form. No photo was selected and no transmission was initiated.

| Live check | Result | Evidence |
| --- | --- | --- |
| Disclosure before transmission | PASS | Provider destination, retention-policy warning, sensitive-information warning, and review requirement are presented alongside the file control before selection. |
| Cancel before upload prevents send | PASS | Closing the logger before file selection removed the analysis control; no request-triggering change event occurred. |
| Result is editable before save | PASS | Dish name, ingredients, servings, calories, protein, carbohydrates, fat, macro source, and note are editable; final save is disabled while the required name is blank. |
| Live provider request/response | BLOCKED | The user explicitly authorized the non-personal `public/recipe-visuals/simple-chicken-rice.png` test image for FlowHF/OpenRouter. Two earlier attempts and one final attempt with refreshed browser file-upload tooling all timed out inside `DOM.setFileInputFiles`, before FlowHF confirmed receipt or returned an analysis. No additional retry was made to avoid an ambiguous duplicate request. |

## Focused regression evidence

Command:

`node --test tests/security-privacy.test.mjs tests/security-privacy-rc.test.mjs`

Result: **36 passed, 0 failed, 0 skipped**.

Covered executable behaviors include:

- meal and kitchen payload allowlisting
- removal of unrelated account, health, history, billing, privilege, and unknown fields
- image count, declared type, binary signature, body-size, and streamed-size limits
- cancellation before preparation/transmission
- stale response invalidation after unmount or account lifetime change
- premium/verified-user authorization before provider access
- strict typed and bounded provider result parsing
- rejection of invalid, negative, infinite, or absurd nutrition values
- private `no-store` responses
- sanitized malformed-input and provider failures
- no raw provider bodies, tokens, or unsafe HTML rendering

## Gate result

**PARTIAL PASS / TOOLING BLOCKED.** Pre-transmission disclosure, cancel-without-send behavior, editable review controls, and all 36 focused provider-boundary regressions passed. The specific non-personal image upload was authorized, but the browser file chooser still timed out before FlowHF confirmed file receipt. Live provider transmission and returned-result inspection therefore remain blocked by the browser harness, not failed product evidence.
