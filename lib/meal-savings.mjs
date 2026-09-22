import {buildGroceryBasket,measuredIngredient,priceGroceryBasket} from './grocery-basket.mjs';
import {fitsMealSlot,recipeApplianceCompatible} from './meal-actions.mjs';
import {validateRecipe} from './recipe-restrictions.mjs';
import {normalizeRecipeMetadata} from './recipe-metadata.mjs';

const positive=value=>typeof value==='number' && Number.isFinite(value) && value>0;
const nonnegative=value=>typeof value==='number' && Number.isFinite(value) && value>=0;
const text=value=>typeof value==='string' && value.trim().length>0;
export function validateWeeklyBudget(value) {
  if(value==null || value==='') return null;
  if(!positive(value)) throw new TypeError('Enter a positive weekly budget, or leave it blank.');
  return value;
}
const signature=context=>JSON.stringify(context);
export const savingsRecipeIdentity=recipe=>signature({id:recipe.id,ingredients:recipe.ingredients,instructions:recipe.instructions,servings:recipe.servings});
function ownedContext(context) {
  if(!text(context.ownerId) || !Array.isArray(context.entries) || !Array.isArray(context.pantry)) throw new TypeError('Use the current account’s confirmed planning context.');
  for(const entry of context.entries) if(entry.ownerId!==context.ownerId || !text(entry.id) || !text(entry.recipe?.id)) throw new TypeError('A planned meal does not belong to this account.');
  const sources=new Map();
  for(const entry of context.entries) {
    const fingerprint=savingsRecipeIdentity(entry.recipe);
    if(sources.has(entry.recipe.id) && sources.get(entry.recipe.id)!==fingerprint) throw new TypeError('Conflicting versions of the same recipe need review.');
    sources.set(entry.recipe.id,fingerprint);
  }
  if(new Set(context.entries.map(entry=>entry.id)).size!==context.entries.length) throw new TypeError('Duplicate meal-slot identity.');
  return validateWeeklyBudget(context.weeklyBudget);
}
export function validateLeftover(record,ownerId,recipes,now=Date.now()) {
  if(!record || record.ownerId!==ownerId || !text(record.id) || record.id.length>128 || !text(record.recipeId) || record.recipeId.length>200 || !text(record.originMealId) || record.originMealId.length>200 || !text(record.createdAt) || record.createdAt.length>64 ||
    !Number.isFinite(Date.parse(record.createdAt)) || Date.parse(record.createdAt)>now ||
    !['available','used','discarded','review'].includes(record.status) ||
    (record.servings!==null && !nonnegative(record.servings)) ||
    !recipes.some(recipe=>recipe.id===record.recipeId && savingsRecipeIdentity(recipe)===record.recipeFingerprint) ||
    Object.keys(record).some(key=>!['id','ownerId','recipeId','recipeFingerprint','originMealId','createdAt','expiresAt','servings','status'].includes(key))) throw new TypeError('Confirm the leftover’s owner, exact source recipe, creation date and remaining servings.');
  if(record.expiresAt!=null && (!text(record.expiresAt) || !Number.isFinite(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt)<Date.parse(record.createdAt)))
    throw new TypeError('An entered leftover expiry must follow its creation date.');
  return record;
}
// The real app has no price adapter yet. Quotes are never manufactured here.
// A future adapter must supply exact units, source, observation time, currency,
// store and fulfillment; stale/incomplete quotes cannot support a savings claim.
function reliableQuotes(quotes,now,currency) {
  return quotes.filter(quote=>text(quote.source) && text(quote.storeId) && quote.currency===currency &&
    ['in-store','pickup','delivery'].includes(quote.fulfillment) &&
    ['verified-live','user-confirmed'].includes(quote.provenance) &&
    text(quote.observedAt) && Number.isFinite(Date.parse(quote.observedAt)) && Date.parse(quote.observedAt)<=now &&
    now-Date.parse(quote.observedAt)<=24*60*60*1000 && positive(quote.packageQuantity) && nonnegative(quote.packagePrice));
}
function entryAllowed(entry,context) {
  return validateRecipe(entry.recipe,context.restrictions || {}).allowed &&
    fitsMealSlot(entry.recipe,entry.slot,context.breakfastPreference) &&
    recipeApplianceCompatible(entry.recipe,context.appliances || []);
}
export function projectMealSavings(context,now=Date.now()) {
  const budget=ownedContext(context), notices=(context.unresolvedSlots || []).map(slot=>slot.reason), recipes=context.recipes || context.entries.map(entry=>entry.recipe);
  const valid=context.entries.filter(entry=>{
    const allowed=entryAllowed(entry,context);
    if(!allowed) notices.push(`Review ${entry.recipe.title || entry.id}: restrictions, meal period or equipment conflict.`);
    return allowed;
  });
  const leftoverPool=new Map(), leftoverUse=[],sourceKeys=new Map();
  for(const record of context.leftovers || []) {
    try {validateLeftover(record,context.ownerId,recipes,now);} catch {notices.push('A leftover record needs confirmation; it was not used.');continue;}
    if(leftoverPool.has(record.id)) {notices.push('Duplicate leftover identity needs review.');leftoverPool.set(record.id,{record,remaining:null});continue;}
    const expired=record.expiresAt!=null && Date.parse(record.expiresAt)<=now;
    if(record.status==='available' && !expired) {
      const key=signature([record.recipeFingerprint,record.originMealId,record.createdAt]),prior=sourceKeys.get(key);
      if(prior) {leftoverPool.get(prior).remaining=null;leftoverPool.set(record.id,{record,remaining:null});notices.push('Duplicate leftover source/time needs review; quantities were not combined.');}
      else {leftoverPool.set(record.id,{record,remaining:record.servings});sourceKeys.set(key,record.id);}
    }
  }
  const cooking=valid.map(entry=>{
    let required=positive(entry.selectedServings) ? entry.selectedServings : null;
    for(const pool of leftoverPool.values()) {
      if(pool.record.recipeId!==entry.recipe.id || !required) continue;
      if(pool.remaining===null) {notices.push(`Confirm leftover servings for ${entry.recipe.title}.`);required=null;break;}
      const used=Math.min(required,pool.remaining);
      if(used) {leftoverUse.push({leftoverId:pool.record.id,mealId:entry.id,recipeId:entry.recipe.id,servings:used});pool.remaining-=used;required-=used;}
    }
    return {...entry,selectedServings:required};
  });
  const basket=buildGroceryBasket(cooking.filter(entry=>entry.selectedServings!==0),context.pantry,context.restrictions || {});
  const pantryProjection=basket.items.map(item=>({id:item.id,key:item.key,dimension:item.dimension,
    required:item.requiredQuantity,available:item.pantryQuantity,
    used:item.state==='unknown' || item.requiredQuantity===null ? null : Math.min(item.pantryQuantity,item.requiredQuantity),
    remaining:item.state==='unknown' || item.requiredQuantity===null ? null : Math.max(0,item.pantryQuantity-item.requiredQuantity),
    shortfall:item.state==='unknown' ? null : item.quantity,state:item.state}));
  const eligibleQuotes=reliableQuotes(context.quotes || [],now,context.currency || 'USD');
  const locations=new Set(eligibleQuotes.map(quote=>`${quote.storeId}|${quote.fulfillment}`));
  const quotes=eligibleQuotes.filter(quote=>context.quoteStoreId && context.fulfillment
    ? quote.storeId===context.quoteStoreId && quote.fulfillment===context.fulfillment : locations.size===1);
  if(locations.size>1 && !quotes.length) notices.push('Choose one store and fulfillment option before comparing a full basket price.');
  // An unquoted basket is not called a zero-cost meal, even when no purchase is needed.
  const prices=quotes.length ? priceGroceryBasket(basket.items,quotes) : {lines:[],knownSubtotal:0,subtotal:null,total:null};
  const complete=!(context.unresolvedSlots || []).length && valid.length===context.entries.length && basket.items.every(item=>item.state!=='unknown') && prices.total!==null;
  const budgetEffect=budget===null || !complete ? null : {budget,total:prices.total,variance:prices.total-budget};
  return {kind:'projection',basket,pantryProjection,leftoverUse,
    leftoverRemaining:[...leftoverPool.values()].map(pool=>({id:pool.record.id,servings:pool.remaining})),
    prices,priceBasis:'product-subtotal-only',priceStatus:complete ? 'complete' : prices.lines.some(line=>line.total!==null) ? 'partial' : 'not-available',
    budgetEffect,notices:[...new Set([...notices,...basket.notices])],
    actualDepletion:false,actualLeftoversCreated:[],savedDollars:null};
}
export function projectedBatchGroups(context) {
  ownedContext(context);
  const groups=new Map();
  for(const entry of context.entries) {
    if(!entryAllowed(entry,context) || !positive(entry.selectedServings) || !positive(entry.recipe.servings)) continue;
    // Full ingredient/method identity prevents combining distinct versions sharing a title/ID.
    const key=signature({id:entry.recipe.id,ingredients:entry.recipe.ingredients,instructions:entry.recipe.instructions,yield:entry.recipe.servings});
    const group=groups.get(key) || {recipeId:entry.recipe.id,recipeFingerprint:savingsRecipeIdentity(entry.recipe),mealIds:[],servings:0,originalYield:entry.recipe.servings};
    group.mealIds.push(entry.id);group.servings+=entry.selectedServings;groups.set(key,group);
  }
  return [...groups.values()].filter(group=>group.mealIds.length>1).map(group=>({...group,scalingMultiplier:group.servings/group.originalYield,projectedSurplusServings:0,actualLeftoversCreated:false}));
}
export function recipeIngredientCostPerServing(recipe,quotes=[],now=Date.now(),currency='USD') {
  if(!positive(recipe.servings) || !recipe.ingredients?.length) return {value:null,basis:'ingredient-consumption-only'};
  const eligible=reliableQuotes(quotes,now,currency);
  if(new Set(eligible.map(quote=>`${quote.storeId}|${quote.fulfillment}`)).size!==1) return {value:null,basis:'ingredient-consumption-only'};
  const basket=buildGroceryBasket([{recipe,selectedServings:recipe.servings}],[],{});
  let total=0;
  for(const item of basket.items) {
    const quote=eligible.find(quote=>quote.key===item.key && quote.dimension===item.dimension);
    if(!quote || item.quantity===null || item.state==='unknown') return {value:null,basis:'ingredient-consumption-only'};
    total+=item.quantity/quote.packageQuantity*quote.packagePrice;
  }
  return {value:Math.round(total/recipe.servings*100)/100,basis:'ingredient-consumption-only',excludes:'Taxes, delivery, service fees and unused package contents'};
}
function preservesNutrition(original,candidate,context) {
  if(!context.nutritionTargets) return true;
  const a=normalizeRecipeMetadata(original).perServing,b=normalizeRecipeMetadata(candidate).perServing;
  return ['calories','protein','carbs','fat'].every(key=>a[key]!==null && b[key]!==null && Math.abs(a[key]-b[key])<0.01);
}
function reducesKnownPurchases(before,after) {
  const old=new Map(before.basket.items.map(item=>[item.id,item.quantity]));
  const next=new Map(after.basket.items.map(item=>[item.id,item.quantity]));
  if(after.basket.items.some(item=>item.state==='needed' && (!old.has(item.id) || item.quantity>old.get(item.id)))) return false;
  return before.basket.items.some(item=>item.state==='needed' && (next.get(item.id) || 0)<item.quantity);
}
export function previewWeekOptimization(context,candidates=[],now=Date.now()) {
  ownedContext(context);
  const before=projectMealSavings(context,now), entries=context.entries.map(entry=>({...entry})),changes=[];
  for(let index=0;index<entries.length;index++) {
    const current=entries[index];
    if(current.locked || current.manual || !positive(current.selectedServings)) continue;
    const currentBasket=buildGroceryBasket([{recipe:current.recipe,selectedServings:current.selectedServings}],context.pantry,context.restrictions || {});
    if(currentBasket.items.some(item=>item.state==='unknown')) continue;
    const currentMissing=currentBasket.items.filter(item=>item.state==='needed').length;
    if(!currentMissing) continue;
    for(const candidate of candidates) {
      if(candidate.ownerId!==context.ownerId || candidate.recipe.id===current.recipe.id || !entryAllowed({...current,recipe:candidate.recipe},context) || !preservesNutrition(current.recipe,candidate.recipe,context)) continue;
      const trialEntries=entries.map((entry,i)=>i===index ? {...entry,recipe:candidate.recipe} : entry);
      const trial=projectMealSavings({...context,entries:trialEntries},now);
      // A pantry-friendly swap must cover the entire resulting plan, not just
      // promise the same inventory to several meals independently.
      if(trial.basket.items.some(item=>item.state==='unknown') || trial.notices.length) continue;
      const candidateBasket=buildGroceryBasket([{recipe:candidate.recipe,selectedServings:current.selectedServings}],context.pantry,context.restrictions || {});
      if(candidateBasket.items.some(item=>item.state!=='owned')) continue;
      const baseline=projectMealSavings({...context,entries},now);
      if(!reducesKnownPurchases(baseline,trial)) continue;
      entries[index]={...current,recipe:candidate.recipe};
      changes.push({mealId:current.id,fromRecipeId:current.recipe.id,toRecipeId:candidate.recipe.id,fromTitle:current.recipe.title,toTitle:candidate.recipe.title,reason:'Uses confirmed pantry quantities with fewer additional ingredient purchases.'});break;
    }
  }
  const projectedContext={...context,entries};
  return {ownerId:context.ownerId,signature:signature(context),changes,entries,before,
    after:projectMealSavings(projectedContext,now),batchGroups:projectedBatchGroups(projectedContext),
    noOp:changes.length===0,confirmed:false,savedDollars:null};
}
export function confirmWeekOptimization(context,preview) {
  ownedContext(context);
  if(preview.ownerId!==context.ownerId || preview.signature!==signature(context)) throw new TypeError('Your plan or preferences changed. Review a fresh optimization preview.');
  // Recompute rather than trusting mutable/client-edited preview entries.
  const candidates=preview.entries.filter(entry=>preview.changes.some(change=>change.toRecipeId===entry.recipe.id)).map(entry=>({ownerId:context.ownerId,recipe:entry.recipe}));
  const recomputed=previewWeekOptimization(context,candidates);
  if(signature(recomputed.changes)!==signature(preview.changes) || signature(recomputed.entries)!==signature(preview.entries) || signature(recomputed.after)!==signature(preview.after)) throw new TypeError('This preview needs to be regenerated.');
  return {...context,entries:recomputed.entries};
}
