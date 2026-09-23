import test from 'node:test';
import assert from 'node:assert/strict';
import {hasAttributedRecipeSource,measuredIngredientCount,recipeCanEnterPlan,recipeCompleteness} from '../lib/recipe-completeness.mjs';

const complete=(changes={})=>({title:'Ground Turkey and Sweet Potato Bowls',sourceUrl:'https://example.com/recipe',servings:4,
  ingredients:['1 lb ground turkey','2 medium sweet potatoes','1 tbsp olive oil','1 tsp smoked paprika','Salt to taste'],
  instructions:['Roast the measured sweet potatoes until tender.','Brown the turkey with the measured seasonings and assemble the bowls.'],...changes});

test('complete attributed recipe with yield and measured quantities may enter a plan',()=>{
  assert.equal(recipeCanEnterPlan(complete()),true);
  assert.equal(measuredIngredientCount(complete()),4);
});

test('provider record with stripped quantities cannot be called complete or enter groceries',()=>{
  const result=recipeCompleteness(complete({ingredients:['lb ground turkey','tbs olive oil','tsp onion powder','tsp garlic powder']}));
  assert.equal(result.complete,false);
  assert.match(result.reason,/quantit|measured/i);
});

test('missing original yield blocks scaling and plan admission',()=>{
  const result=recipeCompleteness(complete({servings:undefined}));
  assert.equal(result.complete,false);
  assert.match(result.reason,/yield/i);
});

test('title food missing from ingredients blocks a mismatched recipe',()=>{
  const result=recipeCompleteness(complete({ingredients:['1 lb ground turkey','1 tbsp olive oil','1 tsp smoked paprika']}));
  assert.equal(result.complete,false);
  assert.deepEqual(result.missingTitleFoods,['potato']);
});

test('to-taste and optional ingredients remain valid while unknown required amounts do not',()=>{
  assert.equal(recipeCanEnterPlan(complete()),true);
  assert.equal(recipeCanEnterPlan(complete({ingredients:[...complete().ingredients,'Fresh herbs as needed']})),true);
  assert.equal(recipeCanEnterPlan(complete({ingredients:[...complete().ingredients,'Fresh herbs']})),false);
});

test('missing source or complete method fails closed',()=>{
  assert.equal(recipeCanEnterPlan(complete({sourceUrl:''})),false);
  assert.equal(recipeCanEnterPlan(complete({sourceUrl:'https://flowhf.com/'})),false);
  assert.equal(recipeCanEnterPlan(complete({sourceUrl:'https://recipes.flowhf.com/item'})),false);
  assert.equal(recipeCanEnterPlan(complete({instructions:['Cook it.']})),false);
});

test('only a secure external URL counts as creator attribution',()=>{
  assert.equal(hasAttributedRecipeSource('https://example.com/recipe'),true);
  for(const value of ['', 'not a url', 'http://example.com/recipe', 'https://flowhf.com/', 'https://recipes.flowhf.com/item'])
    assert.equal(hasAttributedRecipeSource(value),false);
});
