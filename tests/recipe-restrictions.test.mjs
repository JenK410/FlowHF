import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictionProfileFromState, recipeSafetyInput, restrictionPolicy, validateRecipe } from '../lib/recipe-restrictions.mjs';
import { decodeRecipeDiscovery } from '../lib/discovery-contracts.mjs';

const recipe = (ingredients, extras = {}) => ({ ingredients, instructions: ['Measure the named ingredients and cook.'], ...extras });
test('saved UI and server/domain profiles produce the same precedence without borrowing defaults', () => {
  const prefs = { dietPattern: 'Vegan', allergies: 'Peanuts', religiousRules: ['No pork'], extrasDisliked: 'onion', dislikes: ['cilantro'] };
  assert.deepEqual(restrictionProfileFromState({ mealPrefs: prefs }), restrictionProfileFromState(prefs));
  assert.deepEqual(restrictionProfileFromState(null).allergies, []);
  assert.equal(restrictionProfileFromState(null).eatingStyle, undefined);
  const policy = restrictionPolicy(prefs);
  assert.deepEqual(policy.map(group => group.level), [1, 2, 3, 4, 5]);
  assert.equal(validateRecipe(recipe(['whey', 'bacon', 'onion powder', 'cilantro', 'groundnuts']), prefs).allowed, false);
});
test('every safety-bearing component survives the shared adapter, including nested methods and ingredient objects', () => {
  for (const key of ['ingredients', 'ingredientNames', 'required', 'sauces', 'marinades', 'seasonings', 'garnishes', 'toppings', 'optional', 'optionalAdditions', 'substitutions', 'groceryItems', 'instructions', 'method', 'steps', 'cookingGuides', 'flavor']) {
    assert.equal(validateRecipe({ [key]: ['groundnut'] }, { allergies: 'peanut' }).allowed, false, key);
  }
  assert.equal(validateRecipe({ ingredients: [{ name: 'rice', quantity: 1, labelIngredients: ['milk'] }] }, { allergies: 'dairy' }).allowed, false);
  assert.equal(validateRecipe({ recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ text: 'Top with tahini.' }] }] }, { allergies: 'sesame' }).allowed, false);
  assert.ok(recipeSafetyInput({ substitutions: [{ replacement: 'casein' }] }).ingredients.includes('casein'));
});
test('all supported eating-style labels are recognized and restrictive styles exclude actual animal subtypes', () => {
  const styles = ['Omnivore', 'Flexitarian', 'Carnivore', 'Carnivore + fruit', 'Vegetarian', 'Lacto-vegetarian', 'Ovo-vegetarian', 'Lacto-ovo vegetarian', 'Vegan', 'Whole-food plant-based', 'Pescatarian', 'Mediterranean', 'Paleo', 'Keto', 'Low-carbohydrate', 'High-protein', 'Balanced', 'Custom'];
  for (const eatingStyle of styles) assert.equal(validateRecipe(recipe(['salt']), { eatingStyle }).requiresReview, false, eatingStyle);
  for (const eatingStyle of ['Vegan', 'Whole-food plant-based', 'Vegetarian', 'Lacto-vegetarian', 'Ovo-vegetarian', 'Lacto-ovo vegetarian'])
    for (const food of ['lamb', 'prawns', 'anchovies', 'tuna', 'gelatin', 'chorizo', 'duck'])
      assert.equal(validateRecipe(recipe([food]), { eatingStyle }).allowed, false, `${eatingStyle}/${food}`);
  assert.equal(validateRecipe(recipe(['egg']), { eatingStyle: 'Lacto-vegetarian' }).allowed, false);
  assert.equal(validateRecipe(recipe(['cheddar']), { eatingStyle: 'Ovo-vegetarian' }).allowed, false);
  assert.equal(validateRecipe(recipe(['egg', 'milk']), { eatingStyle: 'Lacto-ovo vegetarian' }).allowed, true);
  assert.equal(validateRecipe(recipe(['rice', 'beans']), { eatingStyle: 'Carnivore' }).allowed, false);
  assert.equal(validateRecipe(recipe(['steak', 'apple']), { eatingStyle: 'Carnivore + fruit' }).allowed, true);
  assert.equal(validateRecipe(recipe(['chicken', 'mango']), { eatingStyle: 'Carnivore + fruit' }).allowed, true);
  assert.equal(validateRecipe(recipe(['beef', 'pineapple']), { eatingStyle: 'Carnivore + fruit' }).allowed, true);
  assert.equal(validateRecipe(recipe(['steak', 'rice']), { eatingStyle: 'Carnivore + fruit' }).allowed, false);
  assert.equal(validateRecipe(recipe(['salmon', 'broccoli']), { eatingStyle: 'Carnivore + fruit' }).allowed, false);
  assert.equal(validateRecipe(recipe(['chicken', 'rice']), { eatingStyle: 'Paleo' }).allowed, false);
  assert.equal(validateRecipe(recipe(['trout']), { eatingStyle: 'Pescatarian' }).allowed, true);
});
test('combined restrictions override favorite foods across alias, hidden flavor and optional suggestions', () => {
  const cases = [
    [{ eatingStyle: 'Vegan', medicalRestrictions: ['Gluten-free'], allergies: 'tree nuts' }, ['salmon', 'casein', 'wheat flour', 'cashew cream']],
    [{ eatingStyle: 'Pescatarian', medicalRestrictions: ['Dairy-free'] }, ['chicken broth', 'feta']],
    [{ eatingStyle: 'High-protein', religiousRules: ['Halal'] }, ['bacon', 'mirin']],
    [{ eatingStyle: 'Keto', medicalRestrictions: ['Dairy-free'] }, ['whey', 'ghee']],
    [{ eatingStyle: 'Omnivore', allergies: 'shellfish, sesame, soy' }, ['prawn', 'tahini', 'tamari']],
  ];
  for (const [profile, foods] of cases) for (const food of foods)
    assert.equal(validateRecipe(recipe(['rice'], { optional: [food] }), { ...profile, favorites: [food] }).allowed, false, food);
  assert.equal(validateRecipe(recipe(['rice', 'chickpeas', 'tomato', 'cumin']), cases[0][0]).allowed, true);
});
test('household actual dislikes, allergies, eating styles and religious rules are always mapped independently of same tastes', () => {
  const state = { mealPrefs: { dietPattern: 'Omnivore', householdSameTastes: true, householdMembers: [
    { dislikes: 'onion', allergies: 'peanut', dietPattern: 'Pescatarian', religiousRules: ['No alcohol'] },
  ] } };
  for (const food of ['onion powder', 'groundnut', 'chicken', 'wine']) assert.equal(validateRecipe(recipe([food]), state).allowed, false, food);
  assert.equal(validateRecipe(recipe(['salmon', 'rice']), state).allowed, true);
  assert.equal(validateRecipe(recipe(['onion']), { absoluteDislikes: ['onion'], favorites: ['onion'] }).details[0].level, 4);
});
test('certification-dependent religious products remain unknown/review, never inferred from beef or a badge', () => {
  for (const standard of ['Halal', 'Kosher']) {
    for (const ingredient of ['beef chorizo', 'chicken broth', 'gelatin', 'cheese', 'sauce']) {
      const result = validateRecipe(recipe([ingredient], { certifications: { [standard.toLowerCase()]: true }, dietaryBadges: [standard] }), { religiousRules: [standard] });
      assert.equal(result.allowed, false);
      assert.equal(result.requiresReview, true);
      assert.match(result.notices.join(' '), /certification/);
    }
    assert.equal(validateRecipe(recipe(['rice', 'chickpeas', 'cumin']), { religiousRules: [standard] }).allowed, true);
  }
  assert.equal(validateRecipe(recipe(['beef', 'milk']), { religiousRules: ['Kosher'] }).details.some(item => item.term === 'meat and dairy combined'), true);
});
test('unknown clinical and cultural rules require review without invented sodium/potassium or medical prescriptions', () => {
  for (const rule of ['Renal restrictions', 'Low-FODMAP', 'Low-sodium', 'Diabetes-aware', 'Texture-modified diets']) {
    const result = validateRecipe(recipe(['rice']), { medicalRestrictions: [rule] });
    assert.equal(result.allowed, false);
    assert.equal(result.requiresReview, true);
    assert.match(result.notices.join(' '), /individualized/);
  }
  assert.equal(validateRecipe(recipe(['rice']), { customDietRule: 'my clinician says to limit fluids' }).requiresReview, true);
  assert.equal(validateRecipe(recipe(['onion powder']), { customDietRule: 'No onion' }).allowed, false);
  assert.equal(validateRecipe(recipe(['rice']), { religiousRules: ['Other/custom religious or cultural rule'] }).requiresReview, true);
});
test('explicit alternatives avoid blanket bans but do not suppress another allergen or an added prohibited ingredient', () => {
  const profile = { eatingStyle: 'Vegan', medicalRestrictions: ['Gluten-free'] };
  assert.equal(validateRecipe(recipe(['rice flour', 'oat milk']), { eatingStyle: 'Vegan' }).allowed, true);
  assert.equal(validateRecipe(recipe(['gluten-free rice flour', 'coconut milk', 'vegan cheese']), profile).allowed, true);
  assert.equal(validateRecipe(recipe(['cashew vegan cheese']), { ...profile, allergies: 'nuts' }).allowed, false);
  assert.equal(validateRecipe(recipe(['vegan cheese and whey']), profile).allowed, false);
  assert.equal(validateRecipe(recipe(['gluten-free wheat starch']), { allergies: 'wheat' }).allowed, false);
  assert.equal(validateRecipe(recipe(['pesto sauce']), { allergies: 'nuts' }).requiresReview, true);
});
test('discovery JSON preserves optional unsafe components so client validation cannot lose them', () => {
  const input = { id: 'qa', title: 'QA', category: 'Recipe', cuisine: 'Global', image: '', videoId: '', videoUrl: '', sourceUrl: '', ingredients: ['rice'], ingredientNames: ['rice'], instructions: ['Cook rice.'], tags: [], toppings: ['groundnut'], substitutions: ['whey'] };
  const decoded = decodeRecipeDiscovery({ recipes: [input] }).recipes[0];
  assert.equal(validateRecipe(decoded, { allergies: 'peanut' }).allowed, false);
  assert.equal(validateRecipe(decoded, { eatingStyle: 'Vegan' }).allowed, false);
});
test('malformed deep or cyclic recipe components require review without a stack overflow', () => {
  const loop = { ingredients: [] };
  loop.ingredients.push(loop);
  const result = validateRecipe(loop, {});
  assert.equal(result.requiresReview, true);
  assert.equal(result.allowed, false);
});
