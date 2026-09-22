import { parseLeadingQuantity } from './ingredient-quantity.mjs';
import { ingredientKey } from './meal-actions.mjs';
import { validateRecipe } from './recipe-restrictions.mjs';

// US customary volume; mass and volume never cross-convert without a verified density.
const units = {
  g:['mass',1], gram:['mass',1], grams:['mass',1], kg:['mass',1000],
  oz:['mass',28.349523125], ounce:['mass',28.349523125], ounces:['mass',28.349523125],
  lb:['mass',453.59237], lbs:['mass',453.59237], pound:['mass',453.59237], pounds:['mass',453.59237],
  ml:['volume',1], l:['volume',1000], liter:['volume',1000], liters:['volume',1000],
  cup:['volume',236.5882365], cups:['volume',236.5882365],
  tbsp:['volume',14.78676478125], tablespoon:['volume',14.78676478125], tablespoons:['volume',14.78676478125],
  tsp:['volume',4.92892159375], teaspoon:['volume',4.92892159375], teaspoons:['volume',4.92892159375],
  clove:['clove',1], cloves:['clove',1], slice:['slice',1], slices:['slice',1],
  can:['can',1], cans:['can',1], packet:['packet',1], packets:['packet',1],
};
const round = value => Math.round(value * 1000) / 1000;
const displayUnit = dimension => ({mass:'g',volume:'ml',count:'',clove:'cloves',slice:'slices',can:'cans',packet:'packets'})[dimension] || dimension;
function quantityIdentity(name) {
  const preparations=[...new Set((String(name).match(/\b(raw|cooked|dry|drained)\b/gi) || []).map(value=>value.toLowerCase()))];
  const baseKey=ingredientKey(String(name).replace(/\b(raw|cooked|dry|drained)\b/gi,' ')),preparation=preparations.length>1 ? 'ambiguous' : preparations[0] || 'unspecified';
  return {baseKey,preparation,key:preparation==='unspecified' ? baseKey : `${preparation} ${baseKey}`};
}

export function groceryIsChecked(item, checked = []) {
  return checked.includes(item.id) || checked.includes(item.key) ||
    !!item.baseKey && (checked.includes(item.baseKey) || checked.includes(`${item.baseKey}|${item.dimension}`)); // Preserve explicit legacy markers, never infer purchased stock.
}
export function toggleGroceryChecked(item, checked = []) {
  return groceryIsChecked(item,checked) ? checked.filter(key=>key!==item.id && key!==item.key && key!==item.baseKey && key!==`${item.baseKey}|${item.dimension}`) : [...checked,item.id];
}

export function measuredIngredient(line) {
  const parsed = parseLeadingQuantity(line);
  if (!parsed || parsed.amount <= 0 || parsed.upper !== null) return { ...quantityIdentity(line), quantity:null, dimension:'unknown', original:line };
  const remainder = parsed.remainder;
  const match = remainder.match(/^([a-zA-Z]+)\.?\s+(?:of\s+)?(.+)$/);
  const unit = match && units[match[1].toLowerCase()];
  if (unit) {
    // A package's stated size is part of its identity; do not merge 15oz cans with unspecified cans.
    const name = match[2];
    return {...quantityIdentity(name),quantity:parsed.amount*unit[1],dimension:unit[0],original:line};
  }
  if (/^(?:pinches?|handfuls?|bunches?|bags?|packages?|scoops?|pints?|quarts?|gallons?|jars?|bottles?|sticks?|fluid|fl\b|litres?|litre|milliliters?|millilitres?|kilograms?|grammes?)\b/i.test(remainder)) {
    return {...quantityIdentity(remainder),quantity:null,dimension:'unknown',original:line};
  }
  return {...quantityIdentity(remainder),quantity:parsed.amount,dimension:'count',original:line};
}

/** Pure basket calculation. One input entry = one scheduled cooking occurrence.
 * Unknown yield/quantity is retained for review, never treated as one purchase.
 * Pantry names without quantities indicate ownership only, not sufficient stock.
 */
export function buildGroceryBasket(entries, pantry, profile) {
  const required = new Map(), notices = [];
  for (const {recipe, selectedServings} of entries) {
    const safety = validateRecipe(recipe, profile);
    if (!safety.allowed) { notices.push(...safety.notices, `Excluded recipe: ${recipe.title || 'untitled'}`); continue; }
    const yieldCount = Number(recipe.servings);
    const servingCount = Number(selectedServings);
    const scalable = Number.isFinite(yieldCount) && yieldCount > 0 && Number.isFinite(servingCount) && servingCount > 0;
    if (!scalable) notices.push(`Confirm original yield and selected servings for ${recipe.title || 'this recipe'}.`);
    for (const line of recipe.ingredients || []) {
      const part = measuredIngredient(line);
      if (!part.key) continue;
      const id = `${part.key}|${part.dimension}`;
      const computed = scalable && part.quantity !== null ? part.quantity * servingCount / yieldCount : null;
      const quantity = computed!==null && Number.isFinite(computed) ? computed : null;
      const prior = required.get(id);
      required.set(id, {id,key:part.key,baseKey:part.baseKey,preparation:part.preparation,dimension:part.dimension,quantity:prior ? prior.quantity === null || quantity === null ? null : prior.quantity + quantity : quantity,
        sources:[...(prior?.sources || []),line]});
      const combined=required.get(id);if(combined.quantity!==null && !Number.isFinite(combined.quantity)) combined.quantity=null;
    }
  }
  const inventory = new Map(), ownedUnknown = new Set(),preparations=new Map();
  for (const line of pantry) {
    const part = measuredIngredient(line);
    const variants=preparations.get(part.baseKey) || new Set();variants.add(part.preparation);preparations.set(part.baseKey,variants);
    if (part.quantity === null) ownedUnknown.add(part.key);
    else {
      const id = `${part.key}|${part.dimension}`;
      inventory.set(id, (inventory.get(id) || 0) + part.quantity);
    }
  }
  const items = [...required.values()].map(item => {
    const available = inventory.get(item.id) || 0;
    const incompatibleStock = [...inventory.keys()].some(id => id.startsWith(`${item.key}|`) && id !== item.id);
    const differentPreparation=[...(preparations.get(item.baseKey) || [])].some(preparation=>preparation!==item.preparation);
    const needsReview = item.quantity === null || !Number.isFinite(available) || item.preparation==='ambiguous' || ownedUnknown.has(item.key) || incompatibleStock || differentPreparation;
    const remaining = item.quantity === null ? null : Math.max(0,item.quantity-available);
    const state = differentPreparation || !Number.isFinite(available) || item.preparation==='ambiguous' ? 'unknown' : remaining === 0 ? 'owned' : needsReview ? 'unknown' : 'needed';
    return {...item, requiredQuantity:item.quantity, pantryQuantity:Number.isFinite(available) ? available : null, quantity:remaining,state,
      label:remaining === null ? `${item.key} — confirm quantity (${[...new Set(item.sources)].join('; ')})` : `${round(remaining)} ${displayUnit(item.dimension)} ${item.key}`.replace(/\s+/g,' ').trim(),
      notice:state === 'unknown' ? 'Confirm pantry quantity or recipe measurement; stock has not been assumed sufficient.' : ''};
  });
  return {items, notices:[...new Set(notices)]};
}

/** Quotes must name the exact ingredient, dimension, package quantity and source.
 * No generic chain multiplier, invented unit price, density or delivery fee.
 */
export function priceGroceryBasket(items, quotes = [], fees = {}) {
  const lines = items.filter(item => item.state !== 'owned').map(item => {
    const quote = quotes.find(quote => quote.key === item.key && quote.dimension === item.dimension && quote.source && Number.isFinite(quote.packageQuantity) && quote.packageQuantity > 0 && Number.isFinite(quote.packagePrice) && quote.packagePrice >= 0);
    if (!quote || item.quantity === null || item.state === 'unknown') return {id:item.id,total:null,packages:null};
    const packages = Math.ceil(item.quantity / quote.packageQuantity);
    const total=Math.round(packages*quote.packagePrice*100)/100;
    if(!Number.isFinite(packages) || !Number.isFinite(total)) return {id:item.id,total:null,packages:null};
    return {id:item.id,total,packages,source:quote.source};
  });
  const complete = lines.every(line => line.total !== null);
  const computedSubtotal = Math.round(lines.reduce((sum,line)=>sum+(line.total || 0),0)*100)/100;
  const knownSubtotal=Number.isFinite(computedSubtotal) ? computedSubtotal : null;
  const knownFees = Object.values(fees).filter(value=>typeof value === 'number' && Number.isFinite(value) && value >= 0);
  const feesComplete = Object.values(fees).every(value=>typeof value === 'number' && Number.isFinite(value) && value >= 0);
  const computedTotal=complete && feesComplete && knownSubtotal!==null ? Math.round((knownSubtotal+knownFees.reduce((sum,value)=>sum+value,0))*100)/100 : null;
  return {lines,knownSubtotal,subtotal:complete ? knownSubtotal : null,total:computedTotal!==null && Number.isFinite(computedTotal) ? computedTotal : null};
}
