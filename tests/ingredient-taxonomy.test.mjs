import test from 'node:test';
import assert from 'node:assert/strict';
import {ingredientCategory,isFlavorIngredient,normalizeIngredient} from '../lib/ingredient-taxonomy.mjs';
import {readFile} from 'node:fs/promises';
test('reported spice meals cannot use their flavoring as a meal component',()=>{
  for (const value of ['lemon pepper','red pepper flakes','black pepper','chicken stock powder','beef broth','olive oil','soy sauce']) assert.equal(isFlavorIngredient(value),true,value);
});
test('calendar retains empty positional slots instead of relabeling lunch as breakfast',async()=>{
  const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  const generated=source.slice(source.indexOf('const generatedDays ='),source.indexOf('const { days, quarantinedMeals } ='));
  assert.doesNotMatch(generated,/\}\)\.filter\(Boolean\)/);
  assert.match(source,/if \(!meal\) return \(/);
  assert.match(source,/No compatible meal for this slot yet/);
});
test('basic recipe detection uses foods only and cook mode resets with recipe identity',async()=>{
  const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(source,/const hasPantry = \(pattern: RegExp\) =>\s+pantryFoodItems.some/);
  assert.match(source,/const pantryMatch = \(pattern: RegExp, fallback: string\) =>\s+pantryFoodItems.find/);
  assert.match(source,/setRecipeGuideStep\(0\);\s+setRecipeGuidePlaying\(false\);\s+\}, \[activeRecipe\?\.meal, activeRecipe\?\.recipeId\]\)/);
});
test('real produce is not removed just because its name includes pepper or garlic',()=>{
  for(const value of ['red bell pepper','green peppers','yellow pepper','garlic','onion','green beans']) {
    assert.equal(isFlavorIngredient(value),false,value);
    assert.equal(ingredientCategory(value),'Vegetable',value);
  }
});
test('pantry typo/alias normalization preserves intended food',()=>{
  assert.equal(normalizeIngredient('Cannenelli Beans'),'cannellini beans');
  assert.equal(ingredientCategory('cannenelli beans'),'Legume');
  assert.equal(ingredientCategory('beef chorizo'),'Protein');
  assert.equal(ingredientCategory('turkey drumstick'),'Protein');
});
