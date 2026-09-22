import test from 'node:test';
import assert from 'node:assert/strict';
import {validateWeeklyBudget,projectMealSavings,projectedBatchGroups,previewWeekOptimization,confirmWeekOptimization,savingsRecipeIdentity} from '../lib/meal-savings.mjs';
import {groceryIsChecked,toggleGroceryChecked} from '../lib/grocery-basket.mjs';
const ownerId='fake-qa-savings';
const recipe={id:'rice',title:'Written rice dinner',servings:2,ingredients:['2 cups rice'],instructions:['Cook rice in a saucepan.'],mealPeriods:['lunch','dinner'],mealPeriodSource:'user-confirmed'};
const entry={id:'qa-slot-1',ownerId,recipe,selectedServings:2,slot:2};
const make=extra=>({ownerId,entries:[structuredClone(entry)],pantry:[],leftovers:[],restrictions:{},appliances:['Stove / cooktop'],...extra});
const leftover=extra=>({id:'qa-leftover',ownerId,recipeId:recipe.id,recipeFingerprint:savingsRecipeIdentity(recipe),originMealId:'qa-earlier-meal',createdAt:'2026-09-17T12:00:00Z',servings:1,status:'available',...extra});
const now=Date.parse('2026-09-18T12:00:00Z');
const quote=extra=>({key:'rice',dimension:'volume',packageQuantity:500,packagePrice:4,source:'https://example.invalid/qa-price',storeId:'qa-store',currency:'USD',fulfillment:'in-store',provenance:'user-confirmed',observedAt:'2026-09-18T11:00:00Z',...extra});
test('weekly budget is optional and never silently defaulted or coerced',()=>{
  assert.equal(validateWeeklyBudget(undefined),null);assert.equal(validateWeeklyBudget(''),null);assert.equal(validateWeeklyBudget(50),50);
  for(const value of [0,-1,NaN,Infinity,'50',true]) assert.throws(()=>validateWeeklyBudget(value),/positive/);
});
test('projection preserves entered nutrition, restrictions and all source context',()=>{
  const input=make({weeklyBudget:10,nutritionTargets:{protein:120},restrictions:{eatingStyle:'Vegan'}}),before=structuredClone(input);
  projectMealSavings(input,now);assert.deepEqual(input,before);
});
test('known pantry units convert and exact coverage is projected only',()=>{
  const input=make({pantry:['473.176473 ml rice']});const result=projectMealSavings(input,now);
  assert.equal(result.basket.items[0].state,'owned');assert.equal(result.pantryProjection[0].remaining,0);
  assert.equal(result.actualDepletion,false);assert.deepEqual(input.pantry,['473.176473 ml rice']);
});
test('shortfall is required minus compatible stock, without negative leftovers',()=>{
  const result=projectMealSavings(make({pantry:['1 cup rice']}),now);
  assert.ok(Math.abs(result.basket.items[0].quantity-236.5882365)<1e-6);
  assert.equal(result.pantryProjection[0].remaining,0);
});
test('unknown quantity and incompatible dimensions never imply complete pantry coverage',()=>{
  for(const pantry of [['rice'],['500 g rice']]) {
    const result=projectMealSavings(make({pantry}),now);
    assert.equal(result.basket.items[0].state,'unknown');assert.equal(result.pantryProjection[0].used,null);
  }
});
test('raw, cooked and unspecified stock never silently substitute preparation quantities',()=>{
  const prepared={...recipe,id:'qa-chicken',title:'Chicken dinner',ingredients:['100 g raw chicken']};
  for(const pantry of [['100 g cooked chicken'],['100 g chicken']]) {
    const result=projectMealSavings(make({entries:[{...entry,recipe:prepared}],pantry}),now);
    assert.equal(result.basket.items[0].state,'unknown');assert.equal(result.pantryProjection[0].used,null);
  }
  const known=projectMealSavings(make({entries:[{...entry,recipe:prepared}],pantry:['100 g raw chicken']}),now);
  assert.equal(known.basket.items[0].state,'owned');
});
test('ambiguous preparation notes need review instead of selecting the first qualifier',()=>{
  const prepared={...recipe,id:'qa-ambiguous',ingredients:['100 g raw chicken, cooked']};
  const result=projectMealSavings(make({entries:[{...entry,recipe:prepared}],pantry:['100 g raw chicken, cooked']}),now);
  assert.equal(result.basket.items[0].state,'unknown');assert.equal(result.pantryProjection[0].used,null);
});
test('overflowing ingredient scaling or price arithmetic never publishes Infinity',()=>{
  const extreme={...recipe,servings:1e-320};
  const result=projectMealSavings(make({entries:[{...entry,recipe:extreme}]}),now);
  assert.equal(result.basket.items[0].quantity,null);assert.equal(result.pantryProjection[0].used,null);
  const priced=projectMealSavings(make({quotes:[quote({packagePrice:1e308})],weeklyBudget:50}),now);
  assert.equal(priced.prices.total,null);assert.equal(priced.budgetEffect,null);
});
test('preparation-aware quantity identities preserve explicit legacy checkmarks without assuming pantry stock',()=>{
  const prepared={...recipe,id:'qa-check',ingredients:['100 g raw chicken']};
  const result=projectMealSavings(make({entries:[{...entry,recipe:prepared}]}),now),item=result.basket.items[0];
  assert.equal(groceryIsChecked(item,['chicken|mass']),true);assert.equal(groceryIsChecked(item,[]),false);
  assert.equal(item.state,'needed');assert.deepEqual(toggleGroceryChecked(item,['chicken|mass','unrelated|count']),['unrelated|count']);
});
test('repeated occurrences aggregate before subtracting pantry once',()=>{
  const result=projectMealSavings(make({entries:[entry,{...entry,id:'qa-slot-2'}],pantry:['1 cup rice']}),now);
  assert.ok(Math.abs(result.basket.items[0].quantity-3*236.5882365)<1e-6);
});
test('unknown recipe yield remains an unknown quantity instead of invented servings',()=>{
  const result=projectMealSavings(make({entries:[{...entry,recipe:{...recipe,servings:undefined}}]}),now);
  assert.equal(result.basket.items[0].quantity,null);assert.equal(result.budgetEffect,null);
});
test('explicit exact-source leftovers reduce need once and never mutate actual records',()=>{
  const input=make({entries:[entry,{...entry,id:'qa-slot-2'}],leftovers:[leftover({servings:3})]});const before=structuredClone(input);
  const result=projectMealSavings(input,now);
  assert.equal(result.leftoverUse.reduce((sum,item)=>sum+item.servings,0),3);
  assert.equal(result.leftoverRemaining[0].servings,0);assert.deepEqual(input,before);
  assert.deepEqual(result.actualLeftoversCreated,[]);
});
test('unknown leftover servings retain unknown requirements and cannot be guessed',()=>{
  const result=projectMealSavings(make({leftovers:[leftover({servings:null})]}),now);
  assert.equal(result.leftoverUse.length,0);assert.equal(result.basket.items[0].quantity,null);
});
test('foreign, incompatible, expired and unconfirmed leftovers cannot cover stock',()=>{
  for(const record of [leftover({ownerId:'other'}),leftover({recipeFingerprint:'wrong'}),leftover({expiresAt:'2026-09-18T10:00:00Z'}),leftover({status:'review'})]) {
    const result=projectMealSavings(make({leftovers:[record]}),now);
    assert.equal(result.leftoverUse.length,0);
  }
});
test('no expiry is fabricated for an explicitly available undated leftover',()=>{
  const input=make({leftovers:[leftover({})]});projectMealSavings(input,now);
  assert.equal(input.leftovers[0].expiresAt,undefined);
});
test('batch projection uses actual household servings and repeats with zero invented surplus',()=>{
  const groups=projectedBatchGroups(make({entries:[{...entry,selectedServings:3},{...entry,id:'qa-slot-2',selectedServings:3}]}));
  assert.equal(groups[0].servings,6);assert.equal(groups[0].scalingMultiplier,3);assert.equal(groups[0].projectedSurplusServings,0);
  assert.equal(groups[0].actualLeftoversCreated,false);
  assert.deepEqual(projectedBatchGroups(make({entries:[{...entry,recipe:{...recipe,servings:null}},{...entry,id:'qa-slot-2',recipe:{...recipe,servings:null}}]})),[]);
});
test('allergy, period and equipment conflicts override pantry and leftovers',()=>{
  for(const extra of [{restrictions:{absoluteDislikes:['rice']}},{entries:[{...entry,slot:0}]},{appliances:['Microwave']}]) {
    const result=projectMealSavings(make({pantry:['4 cups rice'],leftovers:[leftover()],...extra}),now);
    assert.equal(result.leftoverUse.length,0);assert.equal(result.budgetEffect,null);assert.ok(result.notices.length);
  }
});
test('absent prices stay unavailable, never zero-cost or savings claims',()=>{
  for(const pantry of [[],['2 cups rice']]) {
    const result=projectMealSavings(make({pantry,weeklyBudget:20}),now);
    assert.equal(result.priceStatus,'not-available');assert.equal(result.budgetEffect,null);assert.equal(result.savedDollars,null);
  }
});
test('fresh complete exact-unit quote supports basket budget variance only',()=>{
  const result=projectMealSavings(make({weeklyBudget:3,quotes:[quote()]}),now);
  assert.equal(result.prices.total,4);assert.deepEqual(result.budgetEffect,{budget:3,total:4,variance:1});
});
test('incomplete, stale or wrong-unit quotes cannot imply a full total',()=>{
  for(const q of [quote({source:''}),quote({observedAt:'2026-09-15T12:00:00Z'}),quote({dimension:'mass'}),quote({currency:'EUR'}),quote({provenance:'modeled-national-average'})]) {
    const result=projectMealSavings(make({weeklyBudget:20,quotes:[q]}),now);assert.equal(result.budgetEffect,null);
  }
});
test('partial basket prices label only known subset and withhold budget total',()=>{
  const result=projectMealSavings(make({entries:[{...entry,recipe:{...recipe,ingredients:['2 cups rice','2 eggs']}}],quotes:[quote()],weeklyBudget:20}),now);
  assert.equal(result.priceStatus,'partial');assert.equal(result.prices.knownSubtotal,4);assert.equal(result.prices.total,null);assert.equal(result.budgetEffect,null);
});
const candidate={ownerId,recipe:{...recipe,id:'eggs',title:'Written egg dinner',ingredients:['2 eggs'],instructions:['Cook eggs in a skillet.']}};
test('optimization preview is explicit, nonmutating and preserves manual/locked slots',()=>{
  const input=make({pantry:['4 eggs'],groceryChecked:['rice'],entries:[entry,{...entry,id:'qa-locked',locked:true}]});const before=structuredClone(input);
  const preview=previewWeekOptimization(input,[candidate],now);
  assert.equal(preview.changes.length,1);assert.equal(preview.entries[1].recipe.id,recipe.id);assert.deepEqual(input,before);
  assert.equal(preview.savedDollars,null);assert.deepEqual(preview.after.actualLeftoversCreated,[]);
  const manual=previewWeekOptimization(make({pantry:['2 eggs'],entries:[{...entry,manual:true}]}),[candidate],now);assert.equal(manual.noOp,true);
});
test('optimization respects whole-week inventory instead of reusing same stock twice',()=>{
  const preview=previewWeekOptimization(make({pantry:['2 eggs'],entries:[entry,{...entry,id:'qa-slot-2'}]}),[candidate],now);
  assert.equal(preview.changes.length,1);
});
test('hard rules, nutrition uncertainty and incompatible period block candidate adoption',()=>{
  for(const extra of [{restrictions:{eatingStyle:'Vegan'}},{nutritionTargets:{protein:100}}]) {
    const preview=previewWeekOptimization(make({pantry:['2 eggs'],...extra}),[candidate],now);assert.equal(preview.noOp,true);
  }
  const preview=previewWeekOptimization(make({pantry:['2 eggs']}),[{...candidate,recipe:{...candidate.recipe,mealPeriods:['breakfast']}}],now);assert.equal(preview.noOp,true);
});
test('stale and foreign previews reject confirmation rather than silently replacing preferences',()=>{
  const context=make({pantry:['2 eggs']}),preview=previewWeekOptimization(context,[candidate]);
  assert.throws(()=>confirmWeekOptimization({...context,weeklyBudget:20},preview),/changed/);
  assert.throws(()=>confirmWeekOptimization(context,{...preview,ownerId:'other'}),/changed/);
  const confirmed=confirmWeekOptimization(context,preview);assert.equal(confirmed.entries[0].recipe.id,'eggs');assert.deepEqual(confirmed.pantry,context.pantry);
});
test('ordinary owner isolation rejects copied meal records and duplicate slot IDs',()=>{
  assert.throws(()=>projectMealSavings(make({entries:[{...entry,ownerId:'other'}]})),/belong/);
  assert.throws(()=>projectMealSavings(make({entries:[entry,entry]})),/Duplicate/);
});
test('same-ID conflicting recipe versions cannot consume another version’s leftovers',()=>{
  assert.throws(()=>projectMealSavings(make({entries:[entry,{...entry,id:'qa-slot-2',recipe:{...recipe,ingredients:['2 eggs']}}],leftovers:[leftover()]}),now),/Conflicting versions/);
});
test('store and fulfillment prices are never combined into a fictional one-store basket',()=>{
  const q2=quote({key:'egg',dimension:'count',storeId:'qa-other',packageQuantity:12,packagePrice:3});
  const context=make({entries:[{...entry,recipe:{...recipe,ingredients:['2 cups rice','2 eggs']}}],quotes:[quote(),q2],weeklyBudget:20});
  const mixed=projectMealSavings(context,now);assert.equal(mixed.prices.total,null);assert.equal(mixed.budgetEffect,null);
  const selected=projectMealSavings({...context,quoteStoreId:'qa-store',fulfillment:'in-store'},now);assert.equal(selected.priceStatus,'partial');
  assert.equal(selected.priceBasis,'product-subtotal-only');
});
