import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLeadingQuantity,scaleIngredientLine} from '../lib/ingredient-quantity.mjs';
test('ASCII and Unicode fractions scale as entire quantities, not just the leading integer',()=>{
  for(const [line,expected] of [['1/2 cup rice','1 cup rice'],['1 1/2 cups rice','3 cups rice'],['1¼ teaspoons paprika','2.5 teaspoons paprika'],['⅓ cup oats','0.667 cup oats'],['  1.2 kg chicken','2.4 kg chicken']]) assert.equal(scaleIngredientLine(line,2),expected);
});
test('quantity ranges scale both endpoints and preserve units/package sizes',()=>{
  assert.equal(scaleIngredientLine('1–2 teaspoons cumin',3),'3–6 teaspoons cumin');
  assert.equal(scaleIngredientLine('1 (15 ounce) can beans',2),'2 (15 ounce) can beans');
});
test('unknown/to-taste quantities remain honest and invalid serving multipliers are rejected',()=>{
  assert.equal(scaleIngredientLine('Salt to taste',2),'Salt to taste');
  assert.equal(parseLeadingQuantity('1/0 cup rice'),null);
  assert.throws(()=>scaleIngredientLine('1 cup rice',0),RangeError);
  assert.throws(()=>scaleIngredientLine('1 cup rice',-2),RangeError);
});
