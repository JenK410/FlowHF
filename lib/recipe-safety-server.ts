import { validateRecipe } from "./nutrition-domain.mjs";

type UserState = Record<string, unknown> | null;
type RecipeLike = {
  ingredients?: string[];
  ingredientNames?: string[];
  instructions?: string[];
  [key: string]: unknown;
};

export function restrictionProfileFromState(state: UserState) {
  const meal =
    state?.mealPrefs && typeof state.mealPrefs === "object"
      ? (state.mealPrefs as Record<string, unknown>)
      : {};
  return {
    eatingStyle: meal.dietPattern,
    allergies: meal.allergies,
    medicalRestrictions: Array.isArray(meal.medicalRestrictions)
      ? meal.medicalRestrictions
      : [],
    religiousRules: Array.isArray(meal.religiousRules)
      ? meal.religiousRules
      : [],
    customDietRule: meal.customDietRule,
    absoluteDislikes: [
      meal.extrasDisliked,
      ...(Array.isArray(meal.dislikes) ? meal.dislikes : []),
    ].filter(Boolean),
    dislikes: Array.isArray(meal.dislikes) ? meal.dislikes : [],
    householdMembers: Array.isArray(meal.householdMembers)
      ? meal.householdMembers
      : [],
  };
}

export function filterRecipesForVerifiedState<T extends RecipeLike>(
  recipes: T[],
  state: UserState,
): T[] {
  const profile = restrictionProfileFromState(state);
  return recipes.filter(
    (recipe) =>
      validateRecipe(
        {
          ingredients: [
            ...(recipe.ingredients || []),
            ...(recipe.ingredientNames || []),
          ],
          optional: recipe.instructions || [],
        },
        profile,
      ).allowed,
  );
}

export function assertRecipeForVerifiedState(
  recipe: RecipeLike,
  state: UserState,
) {
  const result = validateRecipe(
    {
      ingredients: [
        ...(recipe.ingredients || []),
        ...(recipe.ingredientNames || []),
      ],
      optional: recipe.instructions || [],
    },
    restrictionProfileFromState(state),
  );
  return result.allowed ? null : result;
}
