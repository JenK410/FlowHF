import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const developmentPreviewMeta =
  /<meta(?=[^>]*\bname=["']codex-preview["'])(?=[^>]*\bcontent=["']development["'])[^>]*>/i;
const templateRoot = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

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
    readFile(new URL("../app/api/recipes/search/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/20260902090000_onboarding_persistence.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /onboarding_completed/);
  assert.match(page, /onboarding_step/);
  assert.match(page, /status:"completed"/);
  assert.match(page, /partialWorkout/);
  assert.match(page, /activeWorkoutId/);
  assert.match(page, /explicitAsymmetry/);
  assert.match(page, /No estimated measurements are shown/);
  assert.match(page, /if\(!isOwnerProfile\(value\)\)return null/);
  assert.match(page, /pantryBy=\(pattern:RegExp\)=>pantryFoodItems\.filter/);
  assert.match(page, /legacyPantryItems\.filter\(item=>!isSeasoningIngredient\(item\)\)/);
  assert.match(page, /savedScheduleValid/);
  assert.match(page, /seasoningUsedAsMealComponent/);
  assert.match(page, /const mealPeriod=/);
  assert.match(page, /fitsMealSlot\(title,slot\)/);
  assert.match(page, /\["BREAKFAST","LUNCH","DINNER"/);
  assert.match(page, /const proteinEstimate=0/);
  assert.match(page, /violatesRules/);
  assert.match(page, /Whole-food plant-based/);
  assert.match(page, /Full recipe & video →":"View full recipe/);
  assert.doesNotMatch(page, /\^\$\{weeklySlots\} possible schedules/);
  assert.match(page, /pantry===key\|\|pantry\.includes\(key\)\|\|key\.includes\(pantry\)/);
  assert.match(page, /disabled=\{!mealLogValid\}/);
  assert.match(recipeApi, /matchType/);
  assert.match(recipeApi, /exact/);
  assert.match(migration, /flowhf_user_state_backup_20260902/);
  assert.match(migration, /onboarding_step between 1 and 20/);
});

test("trending discovery is attributed, restriction-first, and import-safe", async () => {
  const [page, recipeApi, importApi] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/recipes/search/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/recipes/import/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /Trending Now, chosen for you/);
  assert.match(page, /Popularity never overrides/);
  assert.match(page, /safeTrendingRecipes/);
  assert.match(page, /Verify halal certification by brand/);
  assert.match(page, /Import a recipe link/);
  assert.match(page, /preserves the creator and source/);
  assert.match(recipeApi, /publishedAt/);
  assert.match(recipeApi, /viewCount>=10000/);
  assert.match(importApi, /application\\\/ld\\\+json/);
  assert.match(importApi, /privateHost/);
  assert.match(importApi, /redirect:\s*"error"/);
  assert.match(importApi, /does not download the creator’s video/);
});
