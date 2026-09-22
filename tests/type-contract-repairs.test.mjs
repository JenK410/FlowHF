import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mobilitySupportForExercise,isExerciseCompatibleWithMobility} from '../lib/workout-mobility.mjs';

test('legacy unclassified exercise metadata never grants constrained mobility compatibility',()=>{
  assert.deepEqual(mobilitySupportForExercise('Unknown QA exercise'),['Full mobility']);
  for(const level of ['Bed-based','Chair preferred','Some limitations']) assert.equal(isExerciseCompatibleWithMobility('Unknown QA exercise',level),false);
});
test('recipe catalog misses remain optional and upload choices are narrowed against the canonical diet list',async()=>{
  const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(source,/recipeCatalog: Partial<Record<string, RecipeCardData>>/);
  assert.match(source,/const selected = dietPatterns.find/);
  assert.match(source,/if \(selected\) setUserRecipe/);
  assert.match(source,/diet: prefs.dietPattern \|\| "Custom"/);
});
test('server types are declared without relaxing strictness and API failures preserve discovery state',async()=>{
  const config=JSON.parse(await readFile(new URL('../tsconfig.json',import.meta.url),'utf8'));
  assert.equal(config.compilerOptions.strict,true);
  assert.ok(config.compilerOptions.types.includes('@cloudflare/workers-types'));
  const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(source,/\.then\(decodeStoreDiscovery\)/);
  assert.match(source,/\.then\(decodeRecipeDiscovery\)/);
  assert.match(source,/Your saved recipes have not changed/);
});
