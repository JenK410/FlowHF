import test from 'node:test';
import assert from 'node:assert/strict';
import {nutritionActivityKey,calculateNutritionTargets} from '../lib/nutrition-domain.mjs';
const labels=['Sedentary','Lightly active','Moderately active','Active','Very active'];
test('all saved activity labels map to the correct strictly increasing estimate',()=>{
  assert.deepEqual(labels.map(nutritionActivityKey),['sedentary','light','moderate','very','high']);
  const input={age:35,weight:75,weightUnit:'kg',height:175,heightUnit:'cm',sex:'Man',goal:'maintain'};
  const estimates=labels.map(activity=>calculateNutritionTargets({...input,activity}).tdee);
  for (let i=1;i<estimates.length;i++) assert.ok(estimates[i]>estimates[i-1]);
});
test('canonical keys remain idempotent for existing callers',()=>{
  for(const key of ['sedentary','light','moderate','very','high']) assert.equal(nutritionActivityKey(nutritionActivityKey(key)),key);
});
