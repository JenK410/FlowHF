import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("account API resolves ownership from the verified server session", async () => {
  const route = await read("../app/api/account/state/route.ts");
  assert.match(route, /verifiedUser\(request\)/);
  assert.match(route, /eq\(profiles\.authUserId, user\.id\)/);
  assert.doesNotMatch(route, /body\.(userId|profileId)/);
  assert.match(route, /cache-control.*private, no-store/);
});

test("authenticated hydration and persistence use the account API", async () => {
  const page = await read("../app/page.tsx");
  assert.match(page, /premiumFetch\("\/api\/account\/state"/);
  assert.match(page, /response\.status !== 401/);
  assert.match(page, /supabase\.auth\.refreshSession/);
  assert.match(page, /response\.status === 401/);
  assert.match(page, /supabase\.auth\.signOut\(\{ scope: "local" \}\)/);
  assert.match(page, /method:['"]PUT['"]/);
  assert.match(page, /JSON.stringify\(\{state,expectedRevision\}\)/);
  assert.doesNotMatch(page, /localStorage\.setItem\(`flowhf:user:/);
  assert.match(page, /We couldn’t load your FlowHF account/);
});

test("authenticated sidebar cannot identify the viewer as Guest", async () => {
  const page = await read("../app/page.tsx");
  assert.doesNotMatch(page, /data\.name \|\| "Guest profile"/);
  assert.match(page, /authUser\?\.email/);
});

test("auth provider outages are retryable, not invalid-login responses", async () => {
  const verifier = await read("../lib/supabase-auth-server.ts");
  assert.match(verifier, /!error\.status \|\| error\.status >= 500/);
  assert.match(verifier, /throw new Error\(`Authentication service unavailable/);
  const route = await read("../app/api/account/state/route.ts");
  assert.match(route, /status: 503/);
});

test("development scripts cannot enter offline shell caching", async () => {
  const page = await read("../app/page.tsx");
  const worker = await read("../public/sw.js");
  assert.match(page, /registration\.unregister\(\)/);
  assert.match(worker, /url\.pathname\.startsWith\("\/@"\)/);
  assert.match(worker, /\["localhost", "127\.0\.0\.1", "\[::1\]"\]/);
});

test("failed legacy imports and corrupt saved records cannot bootstrap empty defaults", async () => {
  const route = await read("../app/api/account/state/route.ts");
  assert.match(route, /throw new Error\("Saved account state is unreadable\."\)/);
  assert.match(route, /state = await verifiedUserState\(request, account\.user\.id\);/);
  assert.doesNotMatch(route, /verifiedUserState\([^;]*\.catch\(/);
});

test("entitlements use D1 account state without ongoing legacy preference reads", async () => {
  const resolver = await read("../lib/entitlement-server.ts");
  assert.doesNotMatch(resolver, /verifiedUserState/);
  assert.match(resolver, /preferencesJson: profiles\.preferencesJson/);
  assert.match(resolver, /eq\(profiles\.authUserId, user\.id\)/);
  assert.match(resolver, /from\(accessGrants\)/);
  assert.match(resolver, /from\(subscriptions\)/);
  assert.match(resolver, /try \{\s*user = await verifiedUser\(request\);\s*\} catch/);
  assert.match(resolver, /Account verification is temporarily unavailable/);
});
