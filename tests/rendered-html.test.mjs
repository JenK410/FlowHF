import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const developmentPreviewMeta =
  /<meta(?=[^>]*\bname=["']codex-preview["'])(?=[^>]*\bcontent=["']development["'])[^>]*>/i;
const templateRoot = new URL("../", import.meta.url);

let workerPromise;
async function loadWorker() {
  workerPromise ||= (async () => {
    const root = fileURLToPath(new URL("../dist/server/", import.meta.url));
    const modules = (await readdir(root, { recursive: true }))
      .filter((path) => path.endsWith(".js") || path.endsWith(".mjs"))
      .map((path) => ({ type: "ESModule", path: resolve(root, path) }));
    return new Miniflare(
      convertV4MiniflareOptions({
        workers: [
          {
            name: "flowhf-render-test",
            modules,
            modulesRoot: root,
            compatibilityDate: "2026-09-21",
            compatibilityFlags: ["nodejs_compat"],
            d1Databases: { DB: "flowhf-render-test" },
            serviceBindings: {
              ASSETS: async () => new Response("Not found", { status: 404 }),
            },
          },
        ],
      }),
    );
  })();
  return workerPromise;
}
async function render() {
  const worker = await loadWorker();
  return worker.dispatchFetch("http://localhost/", {
    headers: { accept: "text/html" },
  });
}

async function workerRequest(path, init = {}) {
  const worker = await loadWorker();
  return worker.dispatchFetch(`http://localhost${path}`, init);
}

test.after(async () => {
  if (!workerPromise) return;
  const worker = await workerPromise.catch(() => null);
  await worker?.dispose();
});

test("server renders FlowHF rather than the disposable starter", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.doesNotMatch(html, developmentPreviewMeta);
  assert.match(html, /Flow Health &amp; Fitness|FlowHF/i);
  assert.doesNotMatch(html, /Your site is taking shape/i);
});

test("contains regression guards for persistence, workout completion and grocery isolation", async () => {
  const [page, recipeApi, migration] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../app/api/recipes/search/route.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../supabase/migrations/20260902090000_onboarding_persistence.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);
  assert.match(page, /onboarding_completed/);
  assert.match(page, /onboarding_step/);
  assert.match(page, /status:\s*"completed"/);
  assert.match(page, /partialWorkout/);
  assert.match(page, /activeWorkoutId/);
  assert.match(page, /explicitAsymmetry/);
  assert.match(page, /No estimated measurements are shown/);
  assert.match(page, /if\s*\(!isOwnerProfile\(value\)\)\s*return null/);
  assert.match(page, /pantryBy\s*=\s*\(pattern:\s*RegExp\)\s*=>\s*pantryFoodItems\.filter/);
  assert.match(
    page,
    /legacyPantryItems\.filter\(\s*\(?(?:item)\)?\s*=>\s*!isSeasoningIngredient\(item\)/,
  );
  assert.match(page, /quarantinedMeals/);
  assert.match(page, /Never erase a saved incompatible plan/);
  assert.match(page, /inspectMealSchedule/);
  assert.match(page, /const mealPeriod\s*=/);
  assert.match(page, /fitsMealSlot\(title,\s*slot\)/);
  assert.match(page, /\["BREAKFAST",\s*"LUNCH",\s*"DINNER"/);
  assert.match(page, /const proteinEstimate\s*=\s*0/);
  assert.match(page, /validateRecipe\(fullRecipeFor\(option.title\), restrictionProfile\)/);
  assert.match(page, /Whole-food plant-based/);
  assert.match(page, /Full recipe & video →"\s*:\s*"View full recipe/);
  assert.doesNotMatch(page, /\^\$\{weeklySlots\} possible schedules/);
  assert.match(
    page,
    /buildGroceryBasket\(groceryRecipes\.map/,
  );
  assert.match(page, /disabled=\{!mealLogValid\}/);
  assert.match(recipeApi, /matchType/);
  assert.match(recipeApi, /exact/);
  assert.match(migration, /flowhf_user_state_backup_20260902/);
  assert.match(migration, /onboarding_step between 1 and 20/);
});

test("trending discovery is attributed, restriction-first, and import-safe", async () => {
  const [page, recipeApi, importApi] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../app/api/recipes/search/route.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../app/api/recipes/import/route.ts", import.meta.url),
      "utf8",
    ),
  ]);
  assert.match(page, /Trending Now, chosen for you/);
  assert.match(page, /popularity never[\s\S]*overrides/i);
  assert.match(page, /safeTrendingRecipes/);
  assert.match(page, /Verify halal certification by brand/);
  assert.match(page, /Import a recipe link/);
  assert.match(page, /preserves the creator and source/);
  assert.match(recipeApi, /publishedAt/);
  assert.match(recipeApi, /recipe\.viewCount\s*>=\s*10000/);
  assert.match(importApi, /application\\\/ld\\\+json/);
  assert.match(importApi, /privateHost/);
  assert.match(importApi, /redirect:\s*"error"/);
  assert.match(importApi, /does not download the creator’s video/);
});

test("premium APIs resolve verified identity and authoritative restrictions server-side", async () => {
  const [
    auth,
    entitlement,
    safety,
    search,
    recipeImport,
    webhook,
    page,
    migration,
  ] = await Promise.all([
    readFile(
      new URL("../lib/supabase-auth-server.ts", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../lib/entitlement-server.ts", import.meta.url), "utf8"),
    readFile(
      new URL("../lib/recipe-safety-server.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../app/api/recipes/search/route.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../app/api/recipes/import/route.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../app/api/billing/webhook/route.ts", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../drizzle/0001_square_jamie_braddock.sql", import.meta.url),
      "utf8",
    ),
  ]);
  assert.match(auth, /auth\.getUser\(token\)/);
  assert.match(auth, /flowhf_user_state\?user_id=eq/);
  assert.match(auth, /cache:\s*"no-store"/);
  assert.doesNotMatch(entitlement, /verifiedUserState/);
  assert.match(entitlement, /preferencesJson: profiles\.preferencesJson/);
  assert.match(safety, /filterRecipesForVerifiedState/);
  assert.match(search, /filterRecipesForVerifiedState/);
  assert.match(recipeImport, /assertRecipeForVerifiedState/);
  assert.match(webhook, /stripeWebhookEvents/);
  assert.match(webhook, /duplicate:\s*true/);
  assert.match(migration, /CREATE TABLE `stripe_webhook_events`/);
  assert.match(page, /accessResponse\.ok\s*&&\s*access\.active\s*\?\s*"active"\s*:\s*"pending"/);
  assert.doesNotMatch(
    page,
    /receipt\.paid\)\{setData\(current=>\(\{\.\.\.current,subscriptionStatus:"active"/,
  );
});

test("every premium API invokes the shared server entitlement guard", async () => {
  const paths = [
    "../app/api/recipes/search/route.ts",
    "../app/api/recipes/import/route.ts",
    "../app/api/kitchen/analyze/route.ts",
    "../app/api/meals/analyze/route.ts",
    "../app/api/grocery/stores/route.ts",
  ];
  for (const path of paths) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.match(
      source,
      /await requirePremium\(request\)/,
      `${path} must invoke requirePremium`,
    );
    assert.match(
      source,
      /if\s*\(!entitlement\.ok\)\s*return entitlement\.response/,
      `${path} must reject failed entitlement`,
    );
  }
});
