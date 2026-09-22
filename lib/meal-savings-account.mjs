import {restrictionProfileFromState} from './recipe-restrictions.mjs';
import {validateWeeklyBudget,validateLeftover,previewWeekOptimization,projectedBatchGroups} from './meal-savings.mjs';
import {validateRecipe} from './recipe-restrictions.mjs';
import {fitsMealSlot} from './meal-actions.mjs';

function ownRecipeRecords(state) {
  const records=[...(state.userRecipes || []),...(state.mealPrefs?.addedRecipes || [])],byId=new Map();
  for(const recipe of records) {
    if(!recipe || typeof recipe.id!=='string') continue;
    if(byId.has(recipe.id) && JSON.stringify(byId.get(recipe.id))!==JSON.stringify(recipe)) throw new TypeError('Conflicting private recipe records need review.');
    byId.set(recipe.id,recipe);
  }
  return [...byId.values()];
}
// Explicit user confirmation only. This archives the exact existing written
// recipe, not inferred pantry strings, a search collection or a new recipe.
export function confirmWrittenScheduleSources(prefs,schedule,resolve,profile) {
  const ids={...(prefs.mealRecipeIds || {})},records=[...(prefs.addedRecipes || [])],added=[];
  schedule.forEach((meals,day)=>meals.forEach((title,slot)=>{
    if(!title || ids[`${day}:${slot}`]) return;
    const recipe=resolve(title);
    if(!recipe || recipe.title?.trim().toLowerCase()!==title.trim().toLowerCase() || !recipe.id ||
      !recipe.ingredients?.length || !recipe.instructions?.length || !validateRecipe(recipe,profile).allowed || !fitsMealSlot(recipe,slot,prefs.breakfastPreference)) return;
    const existing=records.find(record=>record.id===recipe.id);
    if(existing && JSON.stringify(existing)!==JSON.stringify(recipe)) throw new TypeError('This source identity already has a different saved recipe. Nothing was changed.');
    if(!existing) {records.push(recipe);added.push(recipe.id);}
    ids[`${day}:${slot}`]=recipe.id;
  }));
  return {...prefs,mealRecipeIds:ids,addedRecipes:records};
}
// Caller supplies identity ONLY from the verified account session. Never from
// a posted userId, browser entitlement flag, preview or recipe owner claim.
export function savingsContextFromState(state,ownerId) {
  if(!state || state.profileId!==ownerId) throw new TypeError('This saved account does not belong to the verified session.');
  const prefs=state.mealPrefs || {},records=ownRecipeRecords(state),entries=[],unresolvedSlots=[];
  if(prefs.mealSchedule!=null && (!Array.isArray(prefs.mealSchedule) || prefs.mealSchedule.length>7 || prefs.mealSchedule.some(meals=>!Array.isArray(meals) || meals.length>6 || meals.some(title=>typeof title!=='string' || title.length>200)))) throw new TypeError('Your saved meal schedule needs review; it was not replaced.');
  const household=(prefs.householdAdults ?? 1)+(prefs.householdChildren ?? 0);
  if(!Number.isInteger(household) || household<1 || household>50) throw new TypeError('Confirm household servings before optimization.');
  (prefs.mealSchedule || []).forEach((meals,day)=>meals.forEach((title,slot)=>{
    if(!title) return;
    const recipeId=prefs.mealRecipeIds?.[`${day}:${slot}`],recipe=records.find(record=>record.id===recipeId);
    if(!recipe || recipe.title.trim().toLowerCase()!==title.trim().toLowerCase()) {unresolvedSlots.push({day,slot,title,reason:'Confirm the exact private recipe source before calculating this slot.'});return;}
    entries.push({id:`${day}:${slot}`,ownerId,day,slot,recipe,selectedServings:household,
      locked:(prefs.mealKeepLocks || []).includes(`${day}:${slot}`),
      manual:(prefs.mealGroceryOverrides || []).some(override=>override.day===day && override.slot===slot && override.recipeId===recipe.id)});
  }));
  let weeklyBudget=null;
  try {weeklyBudget=validateWeeklyBudget(prefs.weeklyBudget);} catch {unresolvedSlots.push({reason:'Your saved weekly budget needs review; it was not used.'});}
  if(prefs.mealKeepLocks!=null && !Array.isArray(prefs.mealKeepLocks)) unresolvedSlots.push({reason:'Your meal keep selections need review; optimization is paused.'});
  return {ownerId,entries,recipes:records,lockChoicesValid:prefs.mealKeepLocks==null || Array.isArray(prefs.mealKeepLocks),unresolvedSlots,pantry:[prefs.pantry || '',prefs.seasonings || ''].join('\n').split(/,|\n/).map(line=>line.trim()).filter(Boolean),
    leftovers:state.mealSavingsLeftovers || [],weeklyBudget,currency:'USD',quotes:[],
    restrictions:restrictionProfileFromState(prefs),appliances:prefs.appliances || [],breakfastPreference:prefs.breakfastPreference,
    nutritionTargets:prefs.macroApproach==='custom' ? {protein:prefs.customProtein,carbs:prefs.customCarbs,fat:prefs.customFat} : prefs.nutritionTargets};
}
export function mealSavingsHomeCue(state,ownerId,now=Date.now()) {
  if(!state.mealPrefs?.mealSchedule) return null;
  try {
    const {preview}=previewAccountMealSavings(state,ownerId,now),summary=preview.before;
    const portions=summary.leftoverUse.reduce((sum,item)=>sum+item.servings,0);
    if(portions) return `${portions} confirmed leftover servings can cover scheduled meals. Review your Food plan before cooking.`;
    const missing=summary.basket.items.find(item=>item.state==='needed');
    if(missing) return `Pantry check: ${missing.key} has a known shortfall for your scheduled meals. Review Food before shopping.`;
    if(summary.notices.length || summary.basket.items.some(item=>item.state==='unknown')) return 'Some meal quantities or saved recipe sources need confirmation. Review Food before relying on pantry coverage.';
    return null;
  } catch {return 'Your saved food-planning details need review. Open Food to check your sources and quantities.';}
}
export function previewAccountMealSavings(state,ownerId,now=Date.now()) {
  const context=savingsContextFromState(state,ownerId);
  const candidates=ownRecipeRecords(state).map(recipe=>({ownerId,recipe}));
  const preview=previewWeekOptimization(context,context.unresolvedSlots.length ? [] : candidates,now);
  return {context,preview};
}
export function applyAccountMealSavings(state,ownerId,preview,now=Date.now()) {
  const current=previewAccountMealSavings(state,ownerId,now);
  if(JSON.stringify(current.preview)!==JSON.stringify(preview)) throw new TypeError('The saved plan changed. Request a new preview.');
  const schedule=(state.mealPrefs?.mealSchedule || []).map(meals=>[...meals]),ids={...(state.mealPrefs?.mealRecipeIds || {})};
  for(const change of preview.changes) {
    const entry=current.preview.entries.find(item=>item.id===change.mealId);
    const original=current.context.entries.find(item=>item.id===change.mealId);
    if(!entry || !original || entry.locked || entry.manual || schedule[entry.day]?.[entry.slot]!==original.recipe.title ||
      ids[`${entry.day}:${entry.slot}`]!==change.fromRecipeId) throw new TypeError('The selected meal changed. Nothing was saved.');
    schedule[entry.day][entry.slot]=entry.recipe.title;ids[`${entry.day}:${entry.slot}`]=entry.recipe.id;
  }
  return {...state,mealPrefs:{...state.mealPrefs,mealSchedule:schedule,mealRecipeIds:ids}};
}
export function prepareMealSavingsSave(input,previous,ownerId,now=Date.now()) {
  if(input.profileId!==ownerId) throw new TypeError('Savings information belongs only to the verified account.');
  if(input.mealPrefs?.weeklyBudget!==previous.mealPrefs?.weeklyBudget) validateWeeklyBudget(input.mealPrefs?.weeklyBudget);
  if(JSON.stringify(input.mealPrefs?.mealKeepLocks)!==JSON.stringify(previous.mealPrefs?.mealKeepLocks) && input.mealPrefs?.mealKeepLocks!==undefined && (!Array.isArray(input.mealPrefs.mealKeepLocks) || input.mealPrefs.mealKeepLocks.some(key=>typeof key!=='string' || !/^[0-6]:[0-5]$/.test(key)))) throw new TypeError('Select actual meal slots to keep.');
  if(JSON.stringify(input.mealPrefs?.mealBatchGroups)!==JSON.stringify(previous.mealPrefs?.mealBatchGroups) && input.mealPrefs?.mealBatchGroups!==undefined) {
    if(!Array.isArray(input.mealPrefs.mealBatchGroups)) throw new TypeError('Select actual supported recipe batches.');
    const valid=projectedBatchGroups(savingsContextFromState(input,ownerId));
    if(input.mealPrefs.mealBatchGroups.some(group=>!(previous.mealPrefs?.mealBatchGroups || []).some(old=>JSON.stringify(old)===JSON.stringify(group)) && !valid.some(candidate=>JSON.stringify(candidate)===JSON.stringify(group)))) throw new TypeError('Batch servings or source references changed. Review a fresh batch projection.');
  }
  if(input.mealSavingsLeftovers===undefined) return {...input,...(previous.mealSavingsLeftovers===undefined ? {} : {mealSavingsLeftovers:previous.mealSavingsLeftovers})};
  if(JSON.stringify(input.mealSavingsLeftovers)===JSON.stringify(previous.mealSavingsLeftovers)) return input;
  if(input.mealSavingsLeftovers!=null && !Array.isArray(input.mealSavingsLeftovers)) throw new TypeError('Leftover records must be a list.');
  const prior=Array.isArray(previous.mealSavingsLeftovers) ? previous.mealSavingsLeftovers : previous.mealSavingsLeftovers==null ? [] : [previous.mealSavingsLeftovers];
  const incoming=input.mealSavingsLeftovers || [],result=[...prior];
  if(incoming.length>1000) throw new TypeError('Too many leftover records. Nothing was changed.');
  const seen=new Set();
  for(const record of incoming) {
    const same=result.findIndex(item=>item?.id===record?.id);
    if(prior.some(item=>JSON.stringify(item)===JSON.stringify(record))) continue;
    validateLeftover(record,ownerId,ownRecipeRecords(input),now);
    if(record.servings!==null && record.servings>1000) throw new TypeError('Confirm a reasonable leftover serving quantity.');
    if(seen.has(record.id)) throw new TypeError('Duplicate leftover identity.');seen.add(record.id);
    if(same>=0) {
      const old=result[same];
      for(const key of ['ownerId','recipeId','recipeFingerprint','originMealId','createdAt']) if(old[key]!==record[key]) throw new TypeError('A leftover source identity cannot be replaced.');
      result[same]=record;
    } else {
      if(result.some(old=>old?.recipeFingerprint===record.recipeFingerprint && old?.originMealId===record.originMealId && old?.createdAt===record.createdAt)) throw new TypeError('Leftovers already exist for this meal and preparation time. Edit the original remaining servings.');
      result.push(record);
    }
  }
  return {...input,...(result.length || input.mealSavingsLeftovers!==undefined ? {mealSavingsLeftovers:result} : {})};
}
