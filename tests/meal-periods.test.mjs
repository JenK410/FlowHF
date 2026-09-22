import test from 'node:test';
import assert from 'node:assert/strict';
import {declaredMealPeriods,reviewedCatalogPeriods,providerCategoryPeriods,confirmRecipePeriod} from '../lib/meal-periods.mjs';
import {fitsMealSlot,inspectMealSchedule,addRecipeToMealSchedule} from '../lib/meal-actions.mjs';
import {decodeRecipeDiscovery} from '../lib/discovery-contracts.mjs';
import {readFileSync} from 'node:fs';
test('unknown recipes never inherit a period from a misleading name or ingredient group',()=>{
  for(const title of ['Egg fried rice','Breakfast dinner salad','Chicken','Creami pudding']) assert.deepEqual(declaredMealPeriods({title}),[]);
  assert.deepEqual(providerCategoryPeriods('Chicken'),{});
  assert.deepEqual(providerCategoryPeriods('Breakfast').mealPeriods,['breakfast']);
  assert.deepEqual(providerCategoryPeriods('Dessert').mealPeriods,['snack']);
});
test('reviewed catalog roles are explicit, immutable and limited to exact known records',()=>{
  const known=reviewedCatalogPeriods('Simple chicken & rice bowl');
  assert.equal(fitsMealSlot(known,0),false);
  assert.equal(fitsMealSlot(known,1),true);
  assert.equal(fitsMealSlot(known,2),true);
  known.mealPeriods.push('breakfast');
  assert.equal(fitsMealSlot(reviewedCatalogPeriods('Simple chicken & rice bowl'),0),false);
  assert.deepEqual(reviewedCatalogPeriods('Random chicken rice'),{});
});
test('explicit user confirmation survives serialization without changing original source',()=>{
  const recipe={id:'qa-rice',title:'Egg fried rice',ingredients:['1 cup rice'],instructions:['Cook rice.']};
  assert.throws(()=>addRecipeToMealSchedule({},[[]],0,2,recipe,{}),/meal period/);
  const confirmed=JSON.parse(JSON.stringify(confirmRecipePeriod(recipe,'dinner')));
  assert.equal(fitsMealSlot(confirmed,2),true);
  assert.equal(fitsMealSlot(confirmed,0),false);
  assert.equal(recipe.mealPeriods,undefined);
  assert.throws(()=>confirmRecipePeriod(recipe,'whatever'),/Choose/);
});
test('unconfirmed saved schedules are quarantined non-destructively with an explicit review reason',()=>{
  const schedule=[['Egg fried rice']];
  const result=inspectMealSchedule(schedule,()=>({ingredients:['rice']}),{}, {pantryOnly:false},[]);
  assert.equal(result.days[0][0],'');
  assert.match(result.quarantinedMeals[0].reason,/not confirmed/);
  assert.deepEqual(schedule,[['Egg fried rice']]);
});
test('discovery decoder preserves declared metadata but never supplies a period for an unknown source',()=>{
  const record={id:'qa-period',title:'Egg fried rice',category:'Chicken',cuisine:'Global',image:'',videoId:'',videoUrl:'',sourceUrl:'',ingredients:['1 cup rice'],ingredientNames:['rice'],instructions:['Cook rice.'],tags:[]};
  assert.equal(decodeRecipeDiscovery({recipes:[record]}).recipes[0].mealPeriods,undefined);
  const confirmed=decodeRecipeDiscovery({recipes:[confirmRecipePeriod(record,'dinner')]}).recipes[0];
  assert.deepEqual(declaredMealPeriods(confirmed),['dinner']);
  assert.deepEqual(declaredMealPeriods({...confirmed,mealPeriodSource:'guessed'}),[]);
  assert.deepEqual(declaredMealPeriods({...confirmed,mealPeriods:['invalid']}),[]);
});
test('UI integration source guard: search cancels calendar generation and confirmation preserves private recipe shape',()=>{
  const source=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
  const search=source.slice(source.indexOf('const searchRecipeLibrary ='),source.indexOf('const loadTrendCategory ='));
  assert.match(search,/requestedPlanGeneration\.current = false/);
  assert.match(source,/requestedPlanGeneration\.current && prefs\.mealSchedule === undefined/);
  assert.match(source,/const next = isPrivateRecipe \? prefs :/);
  assert.match(source,/Confirm \{item\.title\} as/);
});
