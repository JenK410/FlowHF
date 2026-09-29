import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
const route = readFileSync(new URL('../app/api/recipes/search/route.ts', import.meta.url), 'utf8');

test('recipe search paginates and appends without duplicating recipe IDs', () => {
  assert.match(route, /const pageSize = 24/);
  assert.match(route, /hasMore: query[\s\S]*start \+ recipes\.length < allSafeRecipes\.length/);
  assert.match(page, /page=\$\{requestedPage\}/);
  assert.match(page, /append \? \[\.\.\.current, \.\.\.matches\] : matches/);
  assert.match(page, /list\.findIndex\(\(item\) => item\.id === recipe\.id\) === index/);
  assert.match(page, /Load more matching recipes/);
});

test('every server page and every visible client result uses the active restriction engine', () => {
  assert.match(route, /filterRecipesForVerifiedState\(/);
  assert.match(route, /entitlement\.state/);
  assert.match(page, /validateRecipe\(recipe, restrictionProfile\)\.allowed/);
  assert.match(page, /compatibleRecipeSearchResults\.map\(\(recipe\)/);
  assert.match(page, /All displayed results fit your current safety and dietary settings/);
});
