import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('../app/page.tsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../app/globals.css', import.meta.url), 'utf8');

test('recipe discovery exposes useful, accessible filters and truthful sorting', () => {
  for (const label of ['All matches', 'Best matches', '30 minutes or less', 'Uses my pantry', 'Saved']) {
    assert.match(page, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(page, /aria-pressed=\{recipeResultFilter === value\}/);
  assert.match(page, /Highest known protein/);
  assert.match(page, /totalMinutes !== null && facts\.totalMinutes <= 30/);
  assert.match(page, /bFacts\.protein \?\? -1/);
});

test('discovered recipe favorites persist through meal preferences without changing the plan', () => {
  assert.match(page, /favoriteRecipeIds\?: string\[\]/);
  assert.match(page, /const toggleFavoriteRecipe/);
  assert.match(page, /setData\(\(current\) => \(\{ \.\.\.current, mealPrefs: next \}\)\)/);
  assert.match(page, /Your meal plan was not changed/);
  assert.match(page, /aria-label=\{`\$\{saved \? "Remove" : "Save"\} \$\{recipe\.title\}`\}/);
});

test('recipe cards and details distinguish known facts from unavailable data', () => {
  for (const phrase of ['Time unavailable', 'Yield unavailable', 'Protein unavailable', 'Calories unavailable']) {
    assert.match(page, new RegExp(phrase));
  }
  assert.match(page, /No declared allergens in source/);
  assert.match(page, /Pantry comparison unavailable/);
  assert.match(page, /In your pantry/);
  assert.match(page, /Needed/);
  assert.match(page, /Flow will not create a grocery list from an incomplete recipe/);
});

test('recipe result controls and cards have responsive touch-friendly styling', () => {
  assert.match(css, /\.recipe-filter-chips button\{[^}]*min-height:40px/);
  assert.match(css, /\.recipe-save-button\{[^}]*min-height:36px/);
  assert.match(css, /@media\(max-width:390px\)[\s\S]*\.recipe-card-facts\{grid-template-columns:1fr\}/);
  assert.match(css, /\.recipe-filter-empty/);
});
