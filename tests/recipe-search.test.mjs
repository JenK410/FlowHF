import test from 'node:test';
import assert from 'node:assert/strict';
import { recipeQueryTokens, recipeSearchMatch, providerSearchStatus } from '../lib/recipe-search.mjs';
import {readFileSync} from 'node:fs';
test('empty and stopword-only searches are not catalog-wide close matches', () => {
  for (const query of ['', 'healthy high protein recipes', '!!!']) {
    assert.deepEqual(recipeQueryTokens(query), []);
    assert.equal(recipeSearchMatch('Chicken pasta', query), 'broad');
  }
});
test('exact title, close phrase and broad ingredient matches stay distinct', () => {
  assert.equal(recipeSearchMatch('Bourbon Chicken', 'bourbon chicken'), 'exact');
  assert.equal(recipeSearchMatch('Easy Bourbon Chicken', 'bourbon chicken'), 'close');
  assert.equal(recipeSearchMatch('Chicken pasta', 'bourbon chicken'), 'broad');
  assert.equal(recipeSearchMatch('Eggplant curry', 'egg'), 'broad');
});
test('provider failure cannot masquerade as successful empty search', () => {
  assert.throws(() => providerSearchStatus(0, 3), /temporarily unavailable/);
  assert.equal(providerSearchStatus(1, 2), 'partial');
  assert.equal(providerSearchStatus(2, 0), 'complete');
});
test('UI integration source guard: errors retain last good results and stale requests cannot commit or clear newer loading',()=>{
  const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
  const search=page.slice(page.indexOf('const searchRecipeLibrary ='),page.indexOf('const loadTrendCategory ='));
  assert.doesNotMatch(search,/setRecipeSearchResults\(\[\]\)/);
  assert.match(search,/recipeSearchRequest\.current === controller && !controller\.signal\.aborted/);
  assert.match(search,/if \(!isCurrent\(\)\) return/);
  assert.match(search,/decodeRecipeDiscovery\(result\)/);
  assert.match(search,/if \(recipeSearchRequest\.current === controller\) \{/);
});
