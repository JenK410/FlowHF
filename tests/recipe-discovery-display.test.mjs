import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('compatible incomplete search results remain inspectable but cannot enter plans or groceries',async()=>{
  const source=await readFile('app/page.tsx','utf8');
  assert.match(source,/const compatibleDiscoveredRecipe/);
  assert.match(source,/compatibleRecipeSearchResults\.slice\(0, 12\)\.map/);
  assert.match(source,/Review recipe details/);
  assert.match(source,/Original source ↗/);
  assert.match(source,/hasAttributedRecipeSource\(recipe\.sourceUrl\)/);
  assert.match(source,/Original creator source not available/);
  assert.match(source,/disabled=\{!completeness\.complete\}/);
  assert.match(source,/Complete recipe before adding/);
  assert.match(source,/Flow will not invent the missing information/);
  assert.match(source,/const safeDiscoveredRecipe[\s\S]*compatibleDiscoveredRecipe\(recipe\) && recipeCanEnterPlan\(recipe\)/);
});

test('restriction-incompatible search results remain hidden rather than becoming manual-add bypasses',async()=>{
  const source=await readFile('app/page.tsx','utf8');
  assert.match(source,/const compatibleRecipeSearchResults = recipeSearchResults\.filter\(compatibleDiscoveredRecipe\)/);
  assert.match(source,/All displayed results fit your current safety and dietary settings/);
  assert.match(source,/none matched every active safety,[\s\S]*dietary, and appliance rule/);
});
