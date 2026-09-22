import { declaredMealPeriods } from './meal-periods.mjs';
/** @param {unknown} value */
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid discovery response.');
  return /** @type {Record<string, unknown>} */ (value);
}
/** @param {unknown} value */
function text(value) {
  if (typeof value !== 'string') throw new Error('Invalid discovery text.');
  return value;
}
/** @param {unknown} value */
function number(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid discovery number.');
  return value;
}
/** @param {unknown} value */
function nonnegative(value) {
  const result = number(value);
  if (result < 0) throw new Error('Discovery quantities cannot be negative.');
  return result;
}
/** @param {unknown} value */
function strings(value) {
  if (!Array.isArray(value)) throw new Error('Invalid discovery list.');
  return value.map(text);
}
/** Validate untrusted JSON before it can replace the last good store state.
 * @param {unknown} value */
export function decodeStoreDiscovery(value) {
  const result = object(value);
  if (typeof result.error === 'string') throw new Error(result.error);
  if (!Array.isArray(result.stores)) throw new Error('Missing store results.');
  return {
    stores: result.stores.map((entry) => {
      const store = object(entry);
      const latitude = number(store.latitude), longitude = number(store.longitude), distance = number(store.distance);
      if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || distance < 0) throw new Error('Invalid store location.');
      return { name: text(store.name), address: text(store.address), latitude, longitude, distance,
        mapUrl: store.mapUrl === undefined ? undefined : text(store.mapUrl),
        osmId: store.osmId === undefined ? undefined : text(store.osmId) };
    }),
    area: result.area === undefined ? '' : text(result.area),
    accuracyMeters: result.accuracyMeters == null ? undefined : nonnegative(result.accuracyMeters),
  };
}
/** Validate the fields needed to render and schedule a discovered recipe.
 * Optional data is preserved, never filled with fabricated nutrients.
 * @param {unknown} value */
export function decodeRecipeDiscovery(value) {
  const result = object(value);
  if (typeof result.error === 'string') throw new Error(result.error);
  if (!Array.isArray(result.recipes)) throw new Error('Missing recipe results.');
  return { recipes: result.recipes.map((entry) => {
    const recipe = object(entry);
    const servings = recipe.servings == null ? undefined : nonnegative(recipe.servings);
    if (servings === 0) throw new Error('Recipe yield must be positive.');
    return { id: text(recipe.id), title: text(recipe.title), category: text(recipe.category), cuisine: text(recipe.cuisine),
      ...(declaredMealPeriods(recipe).length ? {mealPeriods:declaredMealPeriods(recipe),mealPeriodSource:text(recipe.mealPeriodSource)} : {}),
      image: text(recipe.image), videoId: text(recipe.videoId), videoUrl: text(recipe.videoUrl), sourceUrl: text(recipe.sourceUrl),
      ingredients: strings(recipe.ingredients), ingredientNames: strings(recipe.ingredientNames),
      instructions: strings(recipe.instructions), tags: strings(recipe.tags),
      ...Object.fromEntries(['sauces', 'marinades', 'seasonings', 'garnishes', 'toppings', 'optional', 'substitutions', 'groceryItems', 'allergens', 'required']
        .filter(key => recipe[key] !== undefined).map(key => [key, strings(recipe[key])])),
      creator: recipe.creator === undefined ? undefined : text(recipe.creator),
      ...Object.fromEntries(['prepMinutes','cookMinutes','totalMinutes','fiber','sodium','potassium'].filter(key=>recipe[key]!=null).map(key=>[key,nonnegative(recipe[key])])),
      ...Object.fromEntries(['nutritionBasis','nutritionDataSource','nutritionServingSize'].filter(key=>recipe[key]!==undefined).map(key=>[key,text(recipe[key])])),
      ...(recipe.nutritionKnown === undefined ? {} : {nutritionKnown:strings(recipe.nutritionKnown)}),
      ...(recipe.prepMinutesKnown === true ? {prepMinutesKnown:true} : {}),
      ...(recipe.cookMinutesKnown === true ? {cookMinutesKnown:true} : {}),
      // Provider presence alone is not proof that a video matches a recipe.
      servings,
      calories: recipe.calories == null ? undefined : nonnegative(recipe.calories),
      protein: recipe.protein == null ? undefined : nonnegative(recipe.protein),
      carbs: recipe.carbs == null ? undefined : nonnegative(recipe.carbs),
      fat: recipe.fat == null ? undefined : nonnegative(recipe.fat),
      viewCount: recipe.viewCount === undefined ? undefined : nonnegative(recipe.viewCount),
      publishedAt: recipe.publishedAt === undefined ? undefined : text(recipe.publishedAt),
      matchType: decodeMatchType(recipe.matchType),
    };
  }) };
}
/** @param {unknown} value @returns {'exact' | 'close' | 'broad' | undefined} */
function decodeMatchType(value) {
  if (value === undefined || value === 'exact' || value === 'close' || value === 'broad') return value;
  throw new Error('Invalid recipe match classification.');
}
