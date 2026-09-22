import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecipeToMealSchedule, fitsMealSlot, ingredientKey, inspectMealSchedule, missingRecipeIngredients, recipeApplianceCompatible, recipeUsesOnlyPantry, swapRecipeInSchedule } from '../lib/meal-actions.mjs';
import { persistedAccountState } from '../lib/account-state.mjs';

const selected = { id: 'qa-selected', title: 'Chicken Dinner', mealPeriods:['dinner'],mealPeriodSource:'user-confirmed', ingredients: ['1 cup rice', '4 oz chicken', '1 onion'], ingredientNames: ['rice', 'chicken', 'onion'], instructions: ['Cook the named ingredients.'] };
const schedule = Array.from({ length: 7 }, (_, day) => [`Breakfast ${day}`, `Lunch ${day}`, `Dinner ${day}`]);
test('one recipe add changes exactly one slot and records an explicit one-recipe basket without changing any permanent preferences', () => {
  const prefs = { pantryOnly: true, allergies: '', likes: ['food not owned'], dislikes: [], addedRecipes: [], groceryChecked: ['onion'], mealRecipeIds: { '0:0': 'old-record' } };
  const next = addRecipeToMealSchedule(prefs, schedule, 3, 2, selected, prefs);
  assert.equal(next.pantryOnly, true);
  assert.deepEqual(next.groceryScope, { kind: 'recipe', recipeId: selected.id });
  assert.equal(next.mealRecipeIds['3:2'], selected.id);
  assert.equal(next.mealRecipeIds['0:0'], 'old-record');
  assert.deepEqual(next.addedRecipes, [selected]);
  for (let day = 0; day < 7; day++) for (let slot = 0; slot < 3; slot++)
    assert.equal(next.mealSchedule[day][slot], day === 3 && slot === 2 ? selected.title : schedule[day][slot]);
  assert.deepEqual(prefs.addedRecipes, []);
  assert.equal(schedule[3][2], 'Dinner 3');
  assert.deepEqual(next.likes, prefs.likes);
  assert.deepEqual(next.groceryChecked, prefs.groceryChecked);
});
test('one recipe groceries never include another search result, discretionary flavor or foods merely liked', () => {
  const result = missingRecipeIngredients(selected, ['RICE', 'chicken'], {});
  assert.deepEqual(result, ['1 onion']);
  assert.deepEqual(missingRecipeIngredients(selected, [], { favorites: ['rice'] }), selected.ingredients);
  const duplicate = { ...selected, ingredients: ['1 onion', '2 onions', '1 garlic clove', '2 cups rice'] };
  assert.deepEqual(missingRecipeIngredients(duplicate, ['onions'], {}), ['1 garlic clove', '2 cups rice']);
});
test('ingredient keys are case-insensitive, preserve distinct products, and normalize measured/mixed quantities', () => {
  assert.equal(ingredientKey('1½ cups Onions, diced'), 'onion');
  assert.equal(ingredientKey('1 1/2 cups rice'), 'rice');
  assert.notEqual(ingredientKey('chicken'), ingredientKey('chicken stock'));
  assert.notEqual(ingredientKey('milk'), ingredientKey('almond milk'));
  assert.deepEqual(missingRecipeIngredients({ ingredients: ['1 cup chicken stock'] }, ['chicken'], {}), ['1 cup chicken stock']);
});
test('unsafe add and grocery extraction are rejected before changing any schedule or settings', () => {
  const unsafe = { ...selected, optional: ['onion powder'] };
  const profile = { absoluteDislikes: ['onion'] };
  assert.throws(() => addRecipeToMealSchedule({}, schedule, 1, 2, unsafe, profile), /restriction review/);
  assert.throws(() => missingRecipeIngredients(unsafe, [], profile), /restrictions/);
  assert.equal(schedule[1][2], 'Dinner 1');
  assert.throws(() => addRecipeToMealSchedule({}, schedule, -1, 2, selected, {}), /valid recipe/);
});
test('repeated adds deduplicate the record and override without resetting checked state', () => {
  const first = addRecipeToMealSchedule({ pantryOnly: true, groceryChecked: [] }, schedule, 1, 2, selected, {});
  const second = addRecipeToMealSchedule(first, first.mealSchedule, 1, 2, selected, {});
  assert.equal(second.addedRecipes.length, 1);
  assert.equal(second.mealGroceryOverrides.length, 1);
  assert.deepEqual(second.groceryChecked, []);
});
test('swapping changes only one slot and enforces meal period, pantry and hard restrictions again', () => {
  const substitute = { ...selected, title: 'Turkey Dinner', ingredients: ['4 oz turkey', '1 cup rice'], ingredientNames: ['turkey', 'rice'] };
  const swapped = swapRecipeInSchedule(schedule, 2, 2, substitute, {}, { pantryOnly: true }, ['turkey', 'rice']);
  assert.equal(swapped[2][2], substitute.title);
  assert.deepEqual(swapped[1], schedule[1]);
  assert.deepEqual(swapped[2].slice(0, 2), schedule[2].slice(0, 2));
  assert.throws(() => swapRecipeInSchedule(schedule, 2, 0, substitute, {}, {}, ['turkey', 'rice']), /compatible swap/);
  assert.throws(() => swapRecipeInSchedule(schedule, 2, 2, substitute, {}, { pantryOnly: true }, ['rice']), /compatible swap/);
  assert.throws(() => swapRecipeInSchedule(schedule, 2, 2, substitute, { eatingStyle: 'Vegan' }, { pantryOnly: false }, []), /compatible swap/);
});
test('declared meal periods, never dish names, govern scheduling and explicit any-food breakfast', () => {
  const declared = (title,mealPeriods)=>({title,mealPeriods,mealPeriodSource:'user-confirmed'});
  assert.equal(fitsMealSlot(declared('Egg breakfast sandwich',['breakfast']), 0), true);
  assert.equal(fitsMealSlot(declared('Eggplant pasta',['dinner']), 0), false);
  assert.equal(fitsMealSlot(selected, 0), false);
  assert.equal(fitsMealSlot(selected, 0, 'Any food'), true);
  assert.equal(fitsMealSlot(declared('Chicken salad',['lunch']), 1), true);
  assert.equal(fitsMealSlot(declared('Ninja Creami dessert',['snack']), 3), true);
  assert.equal(fitsMealSlot({title:'Overnight oats'}, 0), false);
  assert.equal(fitsMealSlot('Egg breakfast sandwich', 0), false);
  assert.equal(fitsMealSlot({title:'Chicken Dinner'}, 0,'Any food'), false);
});
test('read-time quarantine preserves all stored meals/settings and prevents unsafe groceries without replacing another slot', () => {
  const saved = [['Egg breakfast', 'Rice salad', 'Onion chicken dinner']];
  const before = structuredClone(saved);
  const result = inspectMealSchedule(saved, title => ({mealPeriods:[title==='Egg breakfast'?'breakfast':title==='Rice salad'?'lunch':'dinner'],mealPeriodSource:'user-confirmed', ingredients: title.includes('Onion') ? ['chicken', 'onion powder'] : ['rice'], identityFound: true }), { absoluteDislikes: ['onion'] }, { pantryOnly: false }, []);
  assert.deepEqual(result.days, [['Egg breakfast', 'Rice salad', '']]);
  assert.equal(result.quarantinedMeals.length, 1);
  assert.equal(result.quarantinedMeals[0].slot, 2);
  assert.deepEqual(saved, before);
  assert.equal(inspectMealSchedule([['Turkey dinner']], () => ({ ingredients: ['turkey'] }), {}, { pantryOnly: false }, []).days[0][0], '');
});
test('explicit recipe grocery permission is confined to its saved ID and slot across persistence, never global pantry permission', () => {
  const next = addRecipeToMealSchedule({ pantryOnly: true }, [['Egg breakfast', 'Rice salad', 'Chicken Dinner']], 0, 2, selected, {});
  const stored = JSON.parse(JSON.stringify(persistedAccountState({ mealPrefs: next }, { userId: 'fake-qa-user', email: 'fake@example.invalid' }))).mealPrefs;
  assert.equal(stored.pantryOnly, true);
  assert.equal(stored.groceryScope.recipeId, selected.id);
  const inspected = inspectMealSchedule(stored.mealSchedule, (title, id) => ({...selected, ingredients: ['chicken'], identityFound: !id || id === selected.id }), {}, stored, []);
  assert.equal(inspected.days[0][2], selected.title);
  assert.equal(inspected.days[0][0], '');
  assert.equal(inspected.days[0][1], '');
});
test('same-titled recipes retain the selected ID, method and grocery ingredients instead of borrowing another record', () => {
  const other = { ...selected, id: 'qa-other', ingredients: ['peanut'], ingredientNames: ['peanut'] };
  const next = addRecipeToMealSchedule({ addedRecipes: [other] }, schedule, 1, 2, selected, { allergies: 'peanut' });
  assert.equal(next.mealRecipeIds['1:2'], selected.id);
  assert.deepEqual(missingRecipeIngredients(next.addedRecipes.find(item => item.id === next.groceryScope.recipeId), [], { allergies: 'peanut' }), selected.ingredients);
});
test('actual written methods enforce appliances even when a recipe title omits them', () => {
  assert.equal(recipeApplianceCompatible({ title: 'Chicken Dinner', instructions: ['Heat the oven to 400°F.'] }, ['Microwave']), false);
  assert.equal(recipeApplianceCompatible({ title: 'Chicken Dinner', instructions: ['Heat the oven to 400°F.'] }, ['Oven']), true);
  assert.equal(recipeApplianceCompatible({ title: 'Creamy chicken', instructions: ['Cook in a skillet.'] }, ['Oven']), false);
  assert.equal(recipeApplianceCompatible({ title: 'Creamy chicken', instructions: ['Cook in a skillet.'] }, ['Stove / cooktop']), true);
  const rejected = inspectMealSchedule([['', '', 'Chicken Dinner']], () => ({ ingredients: ['chicken'], compatibleEnvironment: false }), {}, { pantryOnly: false }, []);
  assert.equal(rejected.days[0][2], '');
  assert.match(rejected.quarantinedMeals[0].reason, /appliance/);
});
test('pantry-only checks never treat an owned substring or liked ingredient as inventory', () => {
  assert.equal(recipeUsesOnlyPantry({ ingredients: ['1 cup milk'] }, ['almond milk']), false);
  assert.equal(recipeUsesOnlyPantry({ ingredients: ['1 large egg', '1 slice cheese'] }, ['egg', 'cheese']), true);
  assert.equal(recipeUsesOnlyPantry(selected, ['chicken', 'rice']), false);
});
