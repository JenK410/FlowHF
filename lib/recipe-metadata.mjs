import { measuredIngredient } from './grocery-basket.mjs';
export const recipeNutrients = ['calories','protein','carbs','fat','fiber','sodium','potassium'];
const clean = value => typeof value === 'string' ? value.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim() : '';
const valid = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
export function resolveRecipeIdentity(title, id, records) {
  const unique=records.filter((record,index)=>records.findIndex(candidate=>candidate.id===record.id)===index);
  const name=String(title).trim().toLowerCase();
  const matches=id ? unique.filter(record=>record.id===id) : unique.filter(record=>record.title.trim().toLowerCase()===name);
  if (matches.length>1) return {status:'ambiguous',source:null};
  if (!matches.length) return {status:id ? 'missing' : 'catalog',source:null};
  if (matches[0].title.trim().toLowerCase()!==name) return {status:'title-mismatch',source:null};
  return {status:'resolved',source:matches[0]};
}
export function captureScheduledRecipeSources(schedule,records) {
  /** @type {Record<string,string>} */
  const mealRecipeIds={};
  const snapshots=new Map();
  schedule.forEach((meals,day)=>meals.forEach((title,slot)=>{
    const identity=resolveRecipeIdentity(title,undefined,records);
    if(identity.source){mealRecipeIds[`${day}:${slot}`]=identity.source.id;snapshots.set(identity.source.id,identity.source);}
  }));
  return {mealRecipeIds,snapshots:[...snapshots.values()]};
}
export function parseRecipeYield(value) {
  if (typeof value === 'number') return value > 0 && value <= 1000 && Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(parseRecipeYield).find(value=>value!==null) ?? null;
  const text=clean(value);
  const match=text.match(/^(?:(?:serves?|servings?|portions?)\s*[:=-]?\s*)?(\d+(?:\.\d+)?)\s*(?:servings?|portions?|people)?$/i);
  return match ? parseRecipeYield(Number(match[1])) : null;
}
export function parseRecipeMinutes(value) {
  if (typeof value === 'number') return valid(value);
  const text=clean(value);
  const iso=text.match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (iso && iso.slice(1).some(Boolean)) return Number(iso[1]||0)*60+Number(iso[2]||0)+Number(iso[3]||0)/60;
  const minutes=text.match(/^(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)$/i);
  return minutes ? Number(minutes[1]) : null;
}
export function recipeInstructions(value) {
  if (typeof value === 'string') return clean(value) ? [clean(value)] : [];
  if (Array.isArray(value)) return value.flatMap(recipeInstructions);
  if (!value || typeof value !== 'object') return [];
  // Section headings are not cooking steps; preserve nested HowToStep order.
  if (value.itemListElement) return recipeInstructions(value.itemListElement);
  return recipeInstructions(value.text || value.description || '');
}
export function creatorDescriptionMetadata(description) {
  const yieldMatch=description.match(/^(?:serves?|servings?|yield)\s*[:=-]?\s*(\d+(?:\.\d+)?)\s*(?:servings?)?\s*$/im);
  const hasPerServing=/\b(?:nutrition|macros)\s+per\s+(?:serve|serving)\b/i.test(description);
  const aliases={calories:'calories?|kcal',protein:'protein',carbs:'carbs?|carbohydrates?',fat:'fat',fiber:'fiber|fibre',sodium:'sodium',potassium:'potassium'};
  const values=Object.fromEntries(recipeNutrients.map(key=>{
    const match=description.match(new RegExp(`\\b(?:${aliases[key]})\\s*(?:per serving)?\\s*[:=]\\s*(\\d+(?:\\.\\d+)?)\\s*(kcal|mg|g)?\\b`,'i'));
    return [key,hasPerServing && match ? nutrientValue(`${match[1]} ${match[2]||''}`.trim(),key) : null];
  }));
  const time = field => parseRecipeMinutes(description.match(new RegExp(`^${field}\\s*(?:time)?\\s*[:=]\\s*(.+)$`,'im'))?.[1]);
  return {...values,servings:yieldMatch ? parseRecipeYield(Number(yieldMatch[1])) : null,
    prepMinutes:time('prep'),cookMinutes:time('cook'),nutritionBasis:hasPerServing ? 'per-serving' : 'unknown',
    nutritionKnown:recipeNutrients.filter(key=>values[key]!==null),nutritionDataSource:'Creator-reported description; not independently verified'};
}
function nutrientValue(value, nutrient) {
  if (typeof value === 'number') return valid(value);
  const match=clean(value).match(/^(\d+(?:\.\d+)?)\s*(kcal|calories?|g|mg)?$/i);
  if (!match) return null;
  const amount=Number(match[1]), unit=(match[2]||'').toLowerCase();
  if (['sodium','potassium'].includes(nutrient)) return unit==='g' ? amount*1000 : !unit || unit==='mg' ? amount : null;
  if (nutrient==='calories') return !unit || /^(kcal|calories?)$/.test(unit) ? amount : null;
  return !unit || unit==='g' ? amount : unit==='mg' ? amount/1000 : null;
}
export function schemaRecipeMetadata(recipe) {
  const nutrition=recipe.nutrition || {};
  const fields={calories:'calories',protein:'proteinContent',carbs:'carbohydrateContent',fat:'fatContent',fiber:'fiberContent',sodium:'sodiumContent',potassium:'potassiumContent'};
  return {servings:parseRecipeYield(recipe.recipeYield),prepMinutes:parseRecipeMinutes(recipe.prepTime),cookMinutes:parseRecipeMinutes(recipe.cookTime),totalMinutes:parseRecipeMinutes(recipe.totalTime),
    ...Object.fromEntries(recipeNutrients.map(key=>[key,nutrientValue(nutrition[fields[key]],key)])),
    nutritionBasis:/^1\s+serving$/i.test(clean(nutrition.servingSize)) ? 'per-serving' : 'unknown',
    nutritionKnown:recipeNutrients.filter(key=>nutrientValue(nutrition[fields[key]],key)!==null),
    nutritionServingSize:clean(nutrition.servingSize),nutritionDataSource:'Published recipe nutrition; not independently verified'};
}
/** Calculations require exact ingredient identity, measurement dimension, and
 * a cited nutrient basis. Missing coverage is never published as a full total.
 * No nutrient database or density is invented by this module. */
export function calculateRecipeNutrition(recipe, nutrientRows = []) {
  const totals=Object.fromEntries(recipeNutrients.map(key=>[key,0]));
  const covered=Object.fromEntries(recipeNutrients.map(key=>[key,0]));
  const ingredients=recipe.ingredients || [], sources=new Set();
  for (const line of ingredients) {
    const part=measuredIngredient(line);
    const preparation=part.preparation || 'unspecified';
    const row=nutrientRows.find(row=>row.key===(part.baseKey || part.key) && row.dimension===part.dimension && (row.preparation || 'unspecified')===preparation && row.source && Number.isFinite(row.basisQuantity) && row.basisQuantity>0);
    if (!row || part.quantity===null) continue;
    sources.add(row.source);
    for (const key of recipeNutrients) if (valid(row[key])!==null) {totals[key]+=row[key]*part.quantity/row.basisQuantity;covered[key]++;}
  }
  const yieldCount=parseRecipeYield(recipe.servings);
  const perServing=Object.fromEntries(recipeNutrients.map(key=>[key,ingredients.length>0 && covered[key]===ingredients.length && yieldCount ? totals[key]/yieldCount : null]));
  return {perServing,coverage:Object.fromEntries(recipeNutrients.map(key=>[key,{matched:covered[key],total:ingredients.length}])),sources:[...sources],
    nutritionDataSource:sources.size ? 'Calculated from measured ingredients and cited nutrient rows' : 'No reliable ingredient nutrient data available'};
}
export function normalizeRecipeMetadata(source, nutrientRows = [], managedVideoVerification = []) {
  const calculated=calculateRecipeNutrition(source,nutrientRows);
  const sourceBasis=source.nutritionBasis;
  const reported=Object.fromEntries(recipeNutrients.map(key=>[key,sourceBasis==='per-serving' && source.nutritionDataSource && (!Array.isArray(source.nutritionKnown) || source.nutritionKnown.includes(key)) ? valid(source[key]) : null]));
  const perServing=Object.fromEntries(recipeNutrients.map(key=>[key,calculated.perServing[key] ?? reported[key]]));
  const prepRaw=source.prepMinutes ?? source.prepTime, cookRaw=source.cookMinutes ?? source.cookTime;
  const prepMinutes=prepRaw===0 && source.prepMinutesKnown!==true ? null : parseRecipeMinutes(prepRaw);
  const cookMinutes=cookRaw===0 && source.cookMinutesKnown!==true ? null : parseRecipeMinutes(cookRaw);
  const declaredTotal=parseRecipeMinutes(source.totalMinutes ?? source.totalTime);
  // Verification comes from a separately managed review registry, NEVER a
  // source/import/account flag. Production currently supplies no such registry.
  const videoMatches = typeof source.videoId==='string' && /^[\w-]{11}$/.test(source.videoId) && managedVideoVerification.some(review=>
    review.recipeId===source.id && review.videoId===source.videoId && review.reviewedBy && review.reviewedAt && Number.isFinite(Date.parse(review.reviewedAt)));
  return {servings:parseRecipeYield(source.servings),prepMinutes,cookMinutes,totalMinutes:declaredTotal ?? (prepMinutes!==null && cookMinutes!==null ? prepMinutes+cookMinutes : null),
    perServing,coverage:calculated.coverage,nutritionDataSource:recipeNutrients.some(key=>calculated.perServing[key]!==null) ? calculated.nutritionDataSource : source.nutritionDataSource || 'Not available',
    nutritionBasis:recipeNutrients.some(key=>perServing[key]!==null) ? 'per-serving' : 'unknown',
    sources:calculated.sources,videoMatches,videoUrl:videoMatches ? `https://www.youtube-nocookie.com/embed/${source.videoId}` : ''};
}
