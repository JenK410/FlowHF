import { restrictionProfileFromState, validateRecipe } from "./recipe-restrictions.mjs";
export { restrictionProfileFromState } from "./recipe-restrictions.mjs";

type UserState = Record<string, unknown> | null;
type RecipeLike = {
  ingredients?: string[];
  ingredientNames?: string[];
  instructions?: string[];
  [key: string]: unknown;
};

export function filterRecipesForVerifiedState<T extends RecipeLike>(
  recipes: T[],
  state: UserState,
): T[] {
  const profile = restrictionProfileFromState(state);
  return recipes.filter(
    (recipe) =>
      validateRecipe(recipe, profile).allowed,
  );
}

export function assertRecipeForVerifiedState(
  recipe: RecipeLike,
  state: UserState,
) {
  const result = validateRecipe(recipe, restrictionProfileFromState(state));
  return result.allowed ? null : result;
}
