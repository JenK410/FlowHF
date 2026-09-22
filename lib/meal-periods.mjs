export const MEAL_PERIODS = ['breakfast', 'lunch', 'dinner', 'snack'];
// Reviewed roles for these exact existing written catalog records. This is
// catalog metadata, not a runtime interpretation of words in an unknown title.
const catalog = {
  "marianna's pantry teriyaki chicken lettuce wraps": ['lunch','dinner'],
  'egg & cheese english muffin breakfast sandwich': ['breakfast'],
  'aussie fitness honey bbq chicken mac & cheese': ['lunch','dinner'],
  'usda berry medley and quinoa breakfast bake': ['breakfast'],
  'usda cheesy bean tostadas': ['lunch','dinner'],
  'usda ground turkey wraps or pinwheels': ['lunch','dinner'],
  'usda baked carrot fries with yogurt-sunflower seed butter dip': ['snack'],
  'usda fresh veggie wraps': ['lunch','dinner'],
  'oven-baked pancakes with spiced pears': ['breakfast'],
  'usda baked tofu bites': ['snack'],
  'usda baked tilapia fish fillets': ['lunch','dinner'],
  'simple chicken & rice bowl': ['lunch','dinner'],
  'simple tuna sandwich or wrap': ['lunch'],
  'simple beans & rice bowl': ['lunch','dinner'],
  'eggs on toast': ['breakfast'],
  'fruit oatmeal bowl': ['breakfast'],
  'yogurt & fruit bowl': ['breakfast','snack'],
  'simple pasta with tomato sauce': ['lunch','dinner'],
  'simple cheese quesadilla': ['lunch','dinner'],
  'simple grilled cheese sandwich': ['lunch'],
  'ground turkey or beef rice bowl': ['lunch','dinner'],
  'simple chicken & vegetable plate': ['lunch','dinner'],
};
export function reviewedCatalogPeriods(key) {
  const periods = catalog[String(key).trim().toLowerCase()];
  return periods ? {mealPeriods:[...periods],mealPeriodSource:'reviewed-catalog'} : {};
}
export function providerCategoryPeriods(category) {
  if (category === 'Breakfast') return {mealPeriods:['breakfast'],mealPeriodSource:'provider-category'};
  if (category === 'Dessert') return {mealPeriods:['snack'],mealPeriodSource:'provider-category'};
  return {};
}
export function declaredMealPeriods(recipe) {
  if (!recipe || typeof recipe !== 'object' || !['reviewed-catalog','provider-category','user-confirmed'].includes(recipe.mealPeriodSource)) return [];
  if (!Array.isArray(recipe.mealPeriods) || !recipe.mealPeriods.length || recipe.mealPeriods.some(period=>!MEAL_PERIODS.includes(period))) return [];
  return [...new Set(recipe.mealPeriods)];
}
export function confirmRecipePeriod(recipe, period) {
  if (!MEAL_PERIODS.includes(period)) throw new Error('Choose breakfast, lunch, dinner, or snack for this recipe.');
  return {...recipe,mealPeriods:[period],mealPeriodSource:'user-confirmed'};
}
