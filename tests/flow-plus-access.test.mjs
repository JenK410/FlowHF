import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Free Flow and Flow+ are presented without blocking the free home experience", async () => {
  const page = await read("../app/page.tsx");
  assert.match(page, /<b>11\.11<\/b>\s*<em>\/ month<\/em>/);
  assert.match(page, /Continue with Free Flow/);
  assert.match(page, /Full personalized meal planning/);
  assert.match(page, /const lockedScreens: Screen\[\] = \["plan", "custom-workout", "meals"\]/);
  assert.doesNotMatch(page, /lockedScreens:[^;]+"workout"/);
  assert.doesNotMatch(page, /const lockedScreens:[\s\S]{0,160}"home"/);
});

test("public sales path uses the approved adaptive positioning, unchanged price, and trial", async () => {
  const page = await read("../app/page.tsx");
  assert.match(page, /Fitness that adapts when life doesn/);
  assert.match(page, /flexible weekly planning/);
  assert.match(page, /Adjust My Day helps reshape the session/);
  assert.match(page, /testerMode \? '\$0' : '\$11\.11'/);
  assert.match(page, /7-day trial/);
  assert.doesNotMatch(page, /\$12\.99|\$79\.99|founding annual/i);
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
  const [guard, route, schema, admin, domain] = await Promise.all([
    read("../lib/entitlement-server.ts"),
    read("../app/api/billing/entitlement/route.ts"),
    read("../db/schema.ts"),
    read("../app/api/admin/access-grants/route.ts"),
    read("../lib/billing-lifecycle.mjs"),
  ]);
  assert.match(guard, /export type FlowAccess = "free" \| "paid" \| "qa"/);
  assert.match(guard, /verifiedUser\(request\)/);
  assert.doesNotMatch(guard, /verifiedUserState/);
  assert.match(guard, /eq\(profiles\.authUserId, user\.id\)/);
  assert.match(guard, /preferencesJson: profiles\.preferencesJson/);
  assert.match(guard, /serverAccessFromRecords\(\{profileId,grants,subscriptions:paidRows\}\)/);
  assert.match(guard, /premiumAccessDecision\(result\)/);
  assert.match(domain, /access:qa\?'qa':paid\?'paid':'free'/);
  assert.match(domain, /FLOW_PLUS_REQUIRED/);
  assert.match(route, /billingIdentity\(request\)/);
  assert.match(schema, /"access_grants"/);
  assert.match(admin, /isFlowHFOwner\(administrator\)/);
  assert.doesNotMatch(admin, /body\.(userId|profileId)/);
});

test("checkout enforces the displayed price and isolates sandbox credentials", async () => {
  const [checkout, webhook, portal, receipt, domain] = await Promise.all([
    read("../app/api/billing/checkout/route.ts"),
    read("../app/api/billing/webhook/route.ts"),
    read("../app/api/billing/portal/route.ts"),
    read("../app/api/billing/receipt/route.ts"),
    read("../lib/billing-lifecycle.mjs"),
  ]);
  assert.match(checkout, /identityConfig\(entitlement,true\)/);
  assert.match(checkout, /assertCanonicalPrice\(price,config\)/);
  assert.match(domain, /unit_amount!==1111/);
  assert.match(domain, /trial_period_days/);
  assert.match(domain, /trialDays:7/);
  assert.match(domain, /interval!=='month'/);
  assert.match(domain, /identity.qaPayment===true\?'test':'live'/);
  assert.match(domain, /STRIPE_TEST_RESTRICTED_KEY/);
  assert.match(domain, /identity.profileId/);
  assert.doesNotMatch(checkout, /payload\.(userId|profileId|subscription)/);
  assert.match(webhook, /stripeWebhookEvents/);
  assert.match(domain, /STRIPE_TEST_WEBHOOK_SECRET/);
  assert.match(portal, /subscriptions\.billingMode/);
  assert.match(receipt, /checkoutId\.startsWith\('cs_test_'\)/);
});

test("inactive and expired subscriptions cannot satisfy premium access", async () => {
  const domain = await read("../lib/billing-lifecycle.mjs");
  assert.match(domain, /\['active','trialing'\].includes\(row.status\)/);
  assert.match(domain, /Date.parse\(row.currentPeriodEnd\)>now/);
  assert.match(domain, /row.billingMode===mode/);
  assert.match(domain, /Date.parse\(grant.expiresAt\)>now/);
});

test("migration is additive and preserves profiles, plans and subscriptions", async () => {
  const [migration, cancellationMigration, cancellationDateMigration] = await Promise.all([
    read("../drizzle/0002_flow_plus_access.sql"),
    read("../drizzle/0004_subscription_cancellation_state.sql"),
    read("../drizzle/0005_subscription_cancel_at.sql"),
  ]);
  assert.match(migration, /CREATE TABLE `access_grants`/);
  assert.match(migration, /ALTER TABLE `subscriptions` ADD `billing_mode`/);
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM|TRUNCATE/i);
  assert.match(cancellationMigration, /ALTER TABLE `subscriptions` ADD `cancel_at_period_end`/);
  assert.doesNotMatch(cancellationMigration, /CREATE TABLE|DROP TABLE|DELETE FROM|TRUNCATE/i);
  assert.match(cancellationDateMigration, /ALTER TABLE `subscriptions` ADD `cancel_at`/);
  assert.doesNotMatch(cancellationDateMigration, /CREATE TABLE|DROP TABLE|DELETE FROM|TRUNCATE/i);
});

test("scheduled cancellation remains active and is disclosed with its service end date", async () => {
  const [page, entitlement, checkout, schema] = await Promise.all([
    read("../app/page.tsx"),
    read("../app/api/billing/entitlement/route.ts"),
    read("../app/api/billing/checkout/route.ts"),
    read("../db/schema.ts"),
  ]);
  assert.match(schema, /cancelAtPeriodEnd: integer\("cancel_at_period_end"/);
  assert.match(entitlement, /cancelAtPeriodEnd: entitlement\.cancelAtPeriodEnd/);
  assert.match(checkout, /cancelAtPeriodEnd:entitlement\.cancelAtPeriodEnd/);
  assert.match(page, /Flow\+ active until/);
  assert.match(page, /cancellation scheduled/);
});
