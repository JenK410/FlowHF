import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');

test('Trending for you query reflects eating style, goal, budget and likes', () => {
  assert.match(source, /"Trending for you"/);
  assert.match(source, /prefs\.dietPattern/);
  assert.match(source, /prefs\.macroGoal === "gain"/);
  assert.match(source, /prefs\.macroGoal === "lose"/);
  assert.match(source, /prefs\.moneySaver \? "budget meal prep"/);
  assert.match(source, /\.\.\.prefs\.likes\.slice\(0, 2\)/);
});

test('trending ranking is safety-first and uses only known nutrition values', () => {
  assert.match(source, /const safeTrendingRecipes = trendingRecipes\.filter\(safeDiscoveredRecipe\)/);
  assert.match(source, /const protein = metadata\.perServing\.protein/);
  assert.match(source, /protein !== null/);
  assert.match(source, /const calories = metadata\.perServing\.calories/);
  assert.match(source, /calories !== null/);
  assert.match(source, /Popularity breaks otherwise similar matches; it never outranks safety/);
  assert.match(source, /personalizedTrendingRecipes\.slice\(0, 8\)/);
});
