import {parseLeadingQuantity} from './ingredient-quantity.mjs';

const explicitUnmeasured=/\b(to taste|as needed|for serving|for garnish|optional)\b/i;
const titleFoodTerms=/\b(chicken|turkey|beef|pork|ham|bacon|salmon|tuna|fish|shrimp|egg|tofu|tempeh|seitan|bean|lentil|chickpea|potato|rice|pasta|macaroni|noodle|oat|bread|bagel|tortilla|cheese|yogurt|cucumber|broccoli|cauliflower|pumpkin|tomato|corn|mushroom|avocado)\w*\b/gi;

const text=value=>typeof value==='string' ? value.trim() : '';
const lines=value=>Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const singular=value=>value.toLowerCase().replace(/ies$/,'y').replace(/oes$/,'o').replace(/s$/,'');

export function measuredIngredientCount(recipe) {
  return lines(recipe?.ingredients).filter(line=>parseLeadingQuantity(line)).length;
}

export function hasAttributedRecipeSource(value) {
  try {
    const url=new URL(text(value));
    const host=url.hostname.toLowerCase().replace(/\.$/,'');
    return url.protocol==='https:' && host!== 'flowhf.com' && !host.endsWith('.flowhf.com');
  } catch {
    return false;
  }
}

export function recipeCompleteness(recipe) {
  const ingredients=lines(recipe?.ingredients),instructions=lines(recipe?.instructions);
  const measured=ingredients.filter(line=>parseLeadingQuantity(line));
  const uncertain=ingredients.filter(line=>!parseLeadingQuantity(line) && !explicitUnmeasured.test(line));
  const ingredientText=singular(ingredients.join(' '));
  const namedFoods=[...new Set((text(recipe?.title).match(titleFoodTerms)||[]).map(singular))];
  const missingTitleFoods=namedFoods.filter(food=>!ingredientText.includes(food));
  const servings=Number(recipe?.servings);
  const sourceUrl=text(recipe?.sourceUrl);
  const complete=ingredients.length>=2 && instructions.length>=2 && measured.length>=2 && !uncertain.length &&
    Number.isFinite(servings) && servings>0 && hasAttributedRecipeSource(sourceUrl) && !missingTitleFoods.length;
  return {complete,measured:measured.length,totalIngredients:ingredients.length,uncertain,missingTitleFoods,
    reason:complete ? '' : !Number.isFinite(servings)||servings<=0 ? 'Confirm the original recipe yield before adding it.'
      : uncertain.length ? 'Confirm quantities for every required ingredient before adding it.'
      : missingTitleFoods.length ? `The ingredient list is missing: ${missingTitleFoods.join(', ')}.`
      : measured.length<2 ? 'Confirm measured ingredient quantities before adding it.'
      : ingredients.length<2||instructions.length<2 ? 'Confirm the complete ingredient list and method before adding it.'
      : !hasAttributedRecipeSource(sourceUrl) ? 'Confirm a secure external recipe source before adding it.' : 'Confirm the complete recipe before adding it.'};
}

export const recipeCanEnterPlan=recipe=>recipeCompleteness(recipe).complete;
