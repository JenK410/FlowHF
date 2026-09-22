import { parseLeadingQuantity } from './ingredient-quantity.mjs';
import { isFlavorIngredient, normalizeIngredient } from './ingredient-taxonomy.mjs';
import { validateRecipe } from './recipe-restrictions.mjs';
import { declaredMealPeriods } from './meal-periods.mjs';
/** Applies declared equipment plus the actual written method, not just a title.
 * An empty inventory means no equipment restriction was supplied, not proof
 * the user owns an appliance. Alternative-method disambiguation needs review.
 * @param {{title?:string,instructions?:string[],equipment?:string|string[],requiredEquipment?:string[]}} recipe @param {string[]} appliances */
export function recipeApplianceCompatible(recipe, appliances) {
  if (!appliances.length) return true;
  const text = [recipe.title || '', ...(recipe.instructions || []), ...(Array.isArray(recipe.equipment) ? recipe.equipment : [recipe.equipment || '']), ...(recipe.requiredEquipment || [])].join(' ').toLowerCase();
  const has = choices => choices.some(choice => appliances.includes(choice));
  if (/\b(?:oven|bake|baked|baking)\b/.test(text.replace(/no[- ]bake/g, '')) && !/air[- ]fry/.test(text) && !has(['Oven', 'Toaster oven', 'Ninja Foodi'])) return false;
  if (/\bair[- ]fry(?:er|ing)?\b/.test(text) && !has(['Air fryer', 'Ninja Foodi'])) return false;
  if (/\b(?:skillet|stovetop|cooktop|saucepan|frying pan)\b/.test(text) && !has(['Stove / cooktop', 'Ninja Foodi'])) return false;
  if (/\bmicrowave\b/.test(text) && !has(['Microwave'])) return false;
  if (/\b(?:instant pot|pressure[- ]cook(?:er|ing)?)\b/.test(text) && !has(['Instant Pot / pressure cooker', 'Ninja Foodi'])) return false;
  if (/\b(?:slow cooker|crock[- ]pot)\b/.test(text) && !has(['Slow cooker / Crock-Pot', 'Ninja Foodi'])) return false;
  if (/\bninja creami\b/.test(text) && !has(['Ninja Creami'])) return false;
  if (/\bblender\b/.test(text) && !has(['Blender', 'Immersion blender'])) return false;
  return true;
}

/** Name normalization, not quantity aggregation. Distinct foods must not match
 * by substring (chicken != chicken stock; milk != almond milk).
 * @param {string} value */
export function ingredientKey(value) {
  const parsed = parseLeadingQuantity(value);
  return normalizeIngredient(parsed?.remainder || value)
    .replace(/^(?:kg|g|grams?|ml|l|liters?|lb|lbs|pounds?|oz|ounces?|cups?|tablespoons?|tbsp|teaspoons?|tsp|cloves?|cans?|slices?)\s+/i, '')
    .replace(/\b(?:large|medium|small|raw|cooked|fresh|frozen|boneless|skinless|shredded|grated|diced|chopped|minced)\s+/g, '')
    .replace(/\b(onions|tomatoes|eggs|garlic cloves|potatoes|carrots|peppers|mushrooms|cucumbers|bananas|apples|lemons|limes|beans|chickpeas|lentils)\b/g, word => ({ onions: 'onion', tomatoes: 'tomato', eggs: 'egg', 'garlic cloves': 'garlic', potatoes:'potato', carrots:'carrot', peppers:'pepper', mushrooms:'mushroom', cucumbers:'cucumber', bananas:'banana', apples:'apple', lemons:'lemon', limes:'lime', beans:'bean', chickpeas:'chickpea', lentils:'lentil' })[word])
    .replace(/,\s*(?:diced|chopped|minced|sliced|drained|rinsed|split).*$/i, '')
    .replace(/\s+/g, ' ').trim();
}
/** @param {{ingredients?: string[], ingredientNames?: string[]}} recipe @param {string[]} pantry @param {unknown} profile */
export function missingRecipeIngredients(recipe, pantry, profile) {
  if (!validateRecipe(recipe, profile).allowed) throw new Error('Review this recipe’s restrictions before adding groceries.');
  const owned = new Set(pantry.map(ingredientKey)), missing = new Map();
  const measured = recipe.ingredients?.length ? recipe.ingredients : recipe.ingredientNames || [];
  for (const item of measured) {
    const key = ingredientKey(item);
    if (key && !owned.has(key) && !missing.has(key)) missing.set(key, item);
  }
  return [...missing.values()];
}
/** @param {unknown} recipe */
export function recipeMealPeriod(recipe) {
  const periods = declaredMealPeriods(recipe);
  return periods.length === 1 ? periods[0] : periods.includes('lunch') && periods.includes('dinner') ? 'main' : periods[0] || 'unknown';
}
/** @param {unknown} recipe @param {number} slot @param {string | undefined} breakfastPreference */
export function fitsMealSlot(recipe, slot, breakfastPreference) {
  const periods = declaredMealPeriods(recipe);
  if (!Number.isInteger(slot) || slot < 0 || slot > 5) return false;
  if (slot === 0 && breakfastPreference === 'Any food') return periods.some(period=>period !== 'snack');
  return periods.includes(slot === 0 ? 'breakfast' : slot === 1 ? 'lunch' : slot === 2 ? 'dinner' : 'snack');
}
/** @param {{ingredients?: string[], ingredientNames?: string[]}} recipe @param {string[]} pantry */
export function recipeUsesOnlyPantry(recipe, pantry) {
  const needed = recipe.ingredients?.length ? recipe.ingredients : recipe.ingredientNames || [];
  return needed.length > 0 && needed.every(item => pantry.map(ingredientKey).includes(ingredientKey(item)));
}
/** Pure, isolated slot mutation. Explicit one-recipe groceries never change
 * the user's permanent pantry mode or add any other search result.
 * @template {object} T
 * @template {{id:string,title:string,ingredients:string[],ingredientNames?:string[]}} R
 * @param {T & {addedRecipes?:R[],mealGroceryOverrides?:{day:number,slot:number,recipeId:string}[],mealRecipeIds?:Record<string,string>}} prefs
 * @param {string[][]} schedule @param {number} day @param {number} slot
 * @param {R} recipe @param {unknown} profile */
export function addRecipeToMealSchedule(prefs, schedule, day, slot, recipe, profile) {
  if (!recipe.id.trim() || !recipe.title.trim() || !recipe.ingredients.length || !Number.isInteger(day) || day < 0 || day > 6 || !Number.isInteger(slot) || slot < 0 || slot > 5) throw new Error('Choose a valid recipe and meal slot.');
  if (!validateRecipe(recipe, profile).allowed) throw new Error('This recipe needs restriction review before it can enter your plan.');
  if (!fitsMealSlot(recipe, slot, /** @type {any} */ (prefs).breakfastPreference)) throw new Error('Confirm a compatible meal period before adding this recipe.');
  const nextSchedule = Array.from({ length: 7 }, (_, index) => [...(schedule[index] || [])]);
  nextSchedule[day][slot] = recipe.title;
  return { ...prefs, mealSchedule: nextSchedule,
    mealRecipeIds: { ...(prefs.mealRecipeIds || {}), [`${day}:${slot}`]: recipe.id },
    addedRecipes: [...(prefs.addedRecipes || []).filter(item => item.id !== recipe.id), recipe],
    mealGroceryOverrides: [...(prefs.mealGroceryOverrides || []).filter(item => item.day !== day || item.slot !== slot), { day, slot, recipeId: recipe.id }],
    groceryScope: { kind: 'recipe', recipeId: recipe.id },
  };
}
/** @param {string[][]} schedule @param {number} day @param {number} slot
 * @param {{title:string,ingredients?:string[],ingredientNames?:string[]}} recipe
 * @param {unknown} profile @param {{pantryOnly?:boolean,breakfastPreference?:string}} preferences @param {string[]} pantry */
export function swapRecipeInSchedule(schedule, day, slot, recipe, profile, preferences, pantry) {
  if (!schedule[day] || !Number.isInteger(slot) || slot < 0 || !fitsMealSlot(recipe, slot, preferences.breakfastPreference) || !validateRecipe(recipe, profile).allowed || (preferences.pantryOnly !== false && !recipeUsesOnlyPantry(recipe, pantry))) throw new Error('No compatible swap for this meal slot.');
  const next = schedule.map(meals => [...meals]);
  next[day][slot] = recipe.title;
  return next;
}

export function seasoningUsedAsMealComponent(title) {
  return /\s(?:&|and|with|plus)\s/i.test(title) && /(?:Plate|Bowl)$/i.test(title) &&
    title.split(/\s+(?:&|and|with|plus)\s+|\s+Plate$|\s+Bowl$/i).some(part => isFlavorIngredient(part));
}
/** Read-time quarantine is deliberately not a migration or destructive save.
 * @template {{ingredients?:string[],ingredientNames?:string[],identityFound?:boolean,compatibleEnvironment?:boolean}} R
 * @param {string[][]} schedule @param {(title:string,id?:string)=>R} resolve
 * @param {unknown} profile
 * @param {{pantryOnly?:boolean,breakfastPreference?:string,mealRecipeIds?:Record<string,string>,mealGroceryOverrides?:{day:number,slot:number,recipeId:string}[]}} prefs
 * @param {string[]} pantry */
export function inspectMealSchedule(schedule, resolve, profile, prefs, pantry) {
  const quarantinedMeals = [];
  const days = schedule.map((meals, day) => meals.map((title, slot) => {
    if (!title) return '';
    const id = prefs.mealRecipeIds?.[`${day}:${slot}`], recipe = resolve(title, id);
    const safety = validateRecipe(recipe, profile);
    const explicitGroceries = (prefs.mealGroceryOverrides || []).some(item => id && item.day === day && item.slot === slot && item.recipeId === id);
    const pantryAllowed = prefs.pantryOnly === false || explicitGroceries || recipeUsesOnlyPantry(recipe, pantry);
    let reason = '';
    if (recipe.identityFound === false) reason = 'The exact saved recipe could not be found. Reload it before using this meal.';
    else if (!safety.allowed) reason = safety.notices.join(' ') || 'Conflicts with your saved ingredient restrictions.';
    else if (recipe.compatibleEnvironment === false) reason = 'Not compatible with your appliance or carbohydrate settings.';
    else if (!pantryAllowed) reason = 'Missing confirmed pantry ingredients. Choose groceries for this meal explicitly.';
    else if (!declaredMealPeriods(recipe).length) reason = 'Meal period not confirmed. Choose breakfast, lunch, dinner, or snack for this saved recipe; its original data is preserved.';
    else if (seasoningUsedAsMealComponent(title) || !fitsMealSlot(recipe, slot, prefs.breakfastPreference)) reason = 'Not compatible with this meal period or uses a seasoning as a meal component.';
    if (reason) { quarantinedMeals.push({ day, slot, title, reason }); return ''; }
    return title;
  }));
  return { days, quarantinedMeals };
}
