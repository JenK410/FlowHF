import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Free Flow and Flow+ are presented without blocking the free home experience", async () => {
  const page = await read("../app/page.tsx");
  assert.match(page, /<b>11\.11<\/b><em>\/ month<\/em>/);
  assert.match(page, /Continue with Free Flow/);
  assert.match(page, /Full personalized meal planning/);
  assert.match(page, /const lockedScreens: Screen\[\] = \["plan", "custom-workout", "meals"\]/);
  assert.doesNotMatch(page, /lockedScreens:[^;]+"workout"/);
  assert.doesNotMatch(page, /const lockedScreens:[\s\S]{0,160}"home"/);
});

test("account recovery, policy review, and direct feature recovery remain available", async () => {
  const [page, today, onboarding] = await Promise.all([
    read("../app/page.tsx"),
    read("../app/today/page.tsx"),
    read("../app/onboarding/page.tsx"),
  ]);
  assert.match(page, /resetPasswordForEmail/);
  assert.match(page, /href="\/terms"/);
  assert.match(page, /href="\/privacy"/);
  assert.match(page, /event\.key === "Escape"/);
  assert.match(today, /intent=today/);
  assert.match(onboarding, /intent=onboarding/);
});

test("entitlements distinguish free, paid and QA without client supplied identity", async () => {
  const [guard, route, schema, admin] = await Promise.all([
    read("../lib/entitlement-server.ts"),
    read("../app/api/billing/entitlement/route.ts"),
    read("../db/schema.ts"),
    read("../app/api/admin/access-grants/route.ts"),
  ]);
  assert.match(guard, /export type FlowAccess = "free" \| "paid" \| "qa"/);
  assert.match(guard, /verifiedUser\(request\)/);
  assert.match(guard, /verifiedUserState\(request, user\.id\)/);
  assert.match(guard, /access: qa \? "qa" : paid \? "paid" : "free"/);
  assert.match(guard, /FLOW_PLUS_REQUIRED/);
  assert.match(route, /resolveFlowAccess\(request\)/);
  assert.match(schema, /"access_grants"/);
  assert.match(admin, /isFlowHFOwner\(administrator\)/);
  assert.doesNotMatch(admin, /body\.(userId|profileId)/);
});

test("checkout enforces the displayed price and isolates sandbox credentials", async () => {
  const [checkout, webhook, portal, receipt] = await Promise.all([
    read("../app/api/billing/checkout/route.ts"),
    read("../app/api/billing/webhook/route.ts"),
    read("../app/api/billing/portal/route.ts"),
    read("../app/api/billing/receipt/route.ts"),
  ]);
  assert.match(checkout, /price_data\]\[unit_amount\]", "1111"/);
  assert.match(checkout, /price_data\]\[recurring\]\[interval\]", "month"/);
  assert.match(checkout, /entitlement\.qaPayment/);
  assert.match(checkout, /STRIPE_TEST_RESTRICTED_KEY/);
  assert.match(checkout, /entitlement\.profileId/);
  assert.doesNotMatch(checkout, /payload\.(userId|profileId|subscription)/);
  assert.match(webhook, /stripeWebhookEvents/);
  assert.match(webhook, /STRIPE_TEST_WEBHOOK_SECRET/);
  assert.match(portal, /subscriptions\.billingMode/);
  assert.match(receipt, /checkoutId\.startsWith\("cs_test_"\)/);
});

test("inactive and expired subscriptions cannot satisfy premium access", async () => {
  const guard = await read("../lib/entitlement-server.ts");
  assert.match(guard, /inArray\(subscriptions\.status, \["active", "trialing"\]\)/);
  assert.match(guard, /!!row\.currentPeriodEnd && isCurrent\(row\.currentPeriodEnd\)/);
  assert.match(guard, /new Date\(expiresAt\)\.getTime\(\) > Date\.now\(\)/);
});

test("migration is additive and preserves profiles, plans and subscriptions", async () => {
  const migration = await read("../drizzle/0002_flow_plus_access.sql");
  assert.match(migration, /CREATE TABLE `access_grants`/);
  assert.match(migration, /ALTER TABLE `subscriptions` ADD `billing_mode`/);
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM|TRUNCATE/i);
});
