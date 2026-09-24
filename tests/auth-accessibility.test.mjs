import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("account modal contains keyboard focus and cleans up scroll locking", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /ref=\{accountDialogRef\}/);
  assert.match(page, /event\.key === "Tab"/);
  assert.match(page, /event\.shiftKey/);
  assert.match(page, /addEventListener\("focusin", keepFocusInside\)/);
  assert.match(page, /removeEventListener\("focusin", keepFocusInside\)/);
  assert.match(page, /document\.body\.style\.overflow = previousOverflow/);
  assert.match(page, /accountOpenerRef\.current\?\.focus\(\)/);
});

test("password reset distinguishes missing email from malformed email", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /if \(!email\.trim\(\)\) return setMessage\("Enter your email address first\."\)/);
  assert.match(page, /Enter a valid email address to reset your password/);
});

test("account creation presents a clear, accessible email-confirmation handoff", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /className="email-confirmation" role="status" aria-labelledby="email-confirmation-title"/);
  assert.match(page, /Confirm your email to finish creating your account/);
  assert.match(page, /Your FlowHF account will not be ready until you open that email/);
  assert.match(page, /check Spam, Junk, or Promotions/);
  assert.match(page, /Your questionnaire answers remain safely on this device/);
  assert.match(page, /I confirmed my email — sign in/);
});

test("desktop and mobile navigation expose one current-page state source", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.equal((page.match(/aria-current=\{screen === n\.id \? "page" : undefined\}/g) || []).length, 2);
  assert.match(page, /<span className="bell" aria-hidden="true">/);
  assert.doesNotMatch(page, /<button className="bell">/);
});

test("onboarding goal fields, progress and selections expose semantics", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  for (const id of ["onboarding-goal", "onboarding-meaningful-change", "onboarding-movement-limitations", "onboarding-extra-likes", "onboarding-extra-avoids", "onboarding-meal-ideas", "onboarding-custom-food-rule", "onboarding-food-allergies", "onboarding-health-guidance"]) {
    assert.ok(page.includes(`htmlFor="${id}"`));
    assert.ok(page.includes(`id="${id}"`));
  }
  assert.match(page, /role="progressbar" aria-label="Onboarding progress"/);
  assert.match(page, /aria-valuemax=\{20\} aria-valuenow=\{step\}/);
  assert.match(page, /aria-pressed=\{\(draft\.bodyAreas \|\| \[\]\)\.includes\(area\)\}/);
  assert.match(page, /aria-label="Height unit"/);
});

test("appliance choices and the distinct repeat-cue control expose their purpose", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /aria-pressed=\{\(mealDraft\.appliances \|\| \[\]\)\.includes\(appliance\)\}/);
  assert.ok(page.includes('aria-label={`Repeat instructions for ${ex.name}`}'));
  assert.doesNotMatch(page, /<button onClick=\{\(\) => say\(`\$\{ex\.name\}\. \$\{ex\.cue\}`\)\}>/);
});

test("age and height errors expose invalid state and linked explanation", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /aria-invalid=\{ageFieldInvalid\}/);
  assert.match(page, /aria-describedby=\{ageFieldInvalid \? "onboarding-age-error" : undefined\}/);
  assert.match(page, /id="onboarding-age-error" role="status"/);
  assert.match(page, /aria-invalid=\{heightFieldInvalid\}/);
  assert.match(page, /aria-describedby=\{heightFieldInvalid \? "onboarding-height-error" : undefined\}/);
  assert.match(page, /id="onboarding-height-error" role="status"/);
  assert.match(page, /className="choice" role="group" aria-label=\{title\}/);
});
