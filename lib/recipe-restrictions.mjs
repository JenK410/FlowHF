/** Shared client/server safety policy. Text matching is not product certification
 * or a medical prescription. Unknown clinical/cultural rules fail for review. */
const groups = {
  dairy: ['milk', 'cream', 'cheese', 'butter', 'yogurt', 'yoghurt', 'whey', 'casein', 'ghee', 'parmesan', 'cheddar', 'mozzarella', 'feta', 'ricotta', 'paneer', 'kefir', 'buttermilk', 'lactalbumin', 'ranch'],
  gluten: ['wheat', 'barley', 'rye', 'malt', 'flour', 'bread', 'breadcrumbs', 'pasta', 'couscous', 'semolina', 'seitan', 'soy sauce'],
  egg: ['egg', 'mayonnaise', 'aioli', 'meringue', 'albumen', 'ranch'],
  peanut: ['peanut', 'groundnut', 'arachis'],
  nuts: ['almond', 'cashew', 'walnut', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'brazil nut', 'pine nut'],
  shellfish: ['shrimp', 'prawn', 'crab', 'lobster', 'scallop', 'clam', 'mussel', 'oyster', 'crayfish'],
  fish: ['fish', 'salmon', 'tuna', 'cod', 'tilapia', 'sardine', 'anchovy', 'anchovies', 'worcestershire', 'bonito', 'trout', 'haddock', 'mackerel'],
  soy: ['soy', 'soya', 'tofu', 'tempeh', 'edamame', 'miso', 'tamari'],
  sesame: ['sesame', 'tahini'],
  pork: ['pork', 'ham', 'bacon', 'prosciutto', 'pepperoni', 'lard', 'pancetta', 'guanciale'],
  beef: ['beef', 'steak', 'veal'],
  alcohol: ['wine', 'beer', 'bourbon', 'rum', 'vodka', 'mirin', 'sake', 'sherry', 'brandy'],
};
const meat = ['meat', 'beef', 'chicken', 'turkey', 'pork', 'lamb', 'goat', 'venison', 'bison', 'duck', 'goose', 'rabbit', 'sausage', 'chorizo', 'gelatin', 'gelatine', 'tallow', ...groups.beef, ...groups.pork];
const seafood = [...groups.fish, ...groups.shellfish];
const animal = [...meat, ...seafood, ...groups.egg, ...groups.dairy, 'honey'];
const fruits = ['fruit', 'apple', 'banana', 'berry', 'berries', 'strawberry', 'raspberry', 'blueberry', 'blackberry', 'peach', 'pear', 'mango', 'orange', 'grape', 'pineapple', 'watermelon', 'cantaloupe', 'honeydew', 'kiwi', 'cherry', 'cherries', 'lemon', 'lime', 'plum', 'apricot', 'pomegranate', 'papaya', 'guava', 'date', 'fig', 'cranberry', 'passion fruit'];
const nonFruitPlants = ['rice', 'pasta', 'bread', 'flour', 'oat', 'quinoa', 'potato', 'corn', 'tortilla', 'bean', 'lentil', 'chickpea', 'pea', 'tofu', 'tempeh', 'seitan', 'vegetable', 'broccoli', 'carrot', 'spinach', 'lettuce', 'tomato', 'cucumber', 'mushroom', 'onion', 'garlic', ...groups.nuts, ...groups.peanut];
const plants = [...nonFruitPlants, ...fruits];
const knownStyles = new Set(['omnivore', 'flexitarian', 'carnivore', 'carnivore + fruit', 'vegetarian', 'lacto-vegetarian', 'ovo-vegetarian', 'lacto-ovo vegetarian', 'vegan', 'whole-food plant-based', 'pescatarian', 'mediterranean', 'paleo', 'keto', 'low-carbohydrate', 'high-protein', 'balanced', 'custom']);
const reviewMedical = new Set(['low-fodmap', 'low-sodium', 'renal restrictions', 'diabetes-aware', 'texture-modified diets', 'other/custom clinician-provided restrictions']);
/** @param {unknown} value @returns {Record<string, unknown>} */
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {};
/** @param {unknown} value @returns {string[]} */
function strings(value) {
  if (Array.isArray(value)) return value.flatMap(strings);
  return typeof value === 'string' ? value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean) : [];
}
/** @param {unknown} value */
const normalize = value => String(value || '').toLowerCase().replace(/[’']/g, '').replace(/[_–—]/g, '-').replace(/\s+/g, ' ').trim();
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text, term) => new RegExp(`\\b${escape(term)}(?:s|es)?\\b`, 'i').test(text);
/** Canonical adapter accepts persisted UI fields and domain/API fields alike.
 * Never adopts another user's state or merges a default persona.
 * @param {unknown} state */
export function restrictionProfileFromState(state) {
  const saved = object(state);
  const profile = saved.mealPrefs ? object(saved.mealPrefs) : saved;
  const members = Array.isArray(profile.householdMembers) ? profile.householdMembers.map(object) : [];
  return {
    eatingStyle: profile.eatingStyle || profile.dietPattern,
    allergies: strings(profile.allergies), medicalRestrictions: strings(profile.medicalRestrictions),
    religiousRules: strings(profile.religiousRules), customDietRule: profile.customDietRule,
    hardDietaryRules: strings(profile.hardDietaryRules),
    absoluteDislikes: [...strings(profile.absoluteDislikes), ...strings(profile.extrasDisliked)],
    dislikes: strings(profile.dislikes),
    householdMembers: members.map(member => ({
      eatingStyle: member.eatingStyle || member.dietPattern,
      allergies: strings(member.allergies), medicalRestrictions: strings(member.medicalRestrictions),
      religiousRules: strings(member.religiousRules), hardDietaryRules: strings(member.hardDietaryRules),
      customDietRule: member.customDietRule,
      absoluteDislikes: [...strings(member.absoluteDislikes), ...strings(member.extrasDisliked)],
      dislikes: strings(member.dislikes),
    })),
  };
}
/** Preserve every safety-bearing field, including structured ingredient objects.
 * Do not flatten a recipe to only its headline components.
 * @param {unknown} value @param {number} [depth] @returns {string[]} */
function componentText(value, depth = 0) {
  if (depth > 30) return ['FLOW_UNINSPECTABLE_COMPONENT'];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(entry => componentText(entry, depth + 1));
  if (!value || typeof value !== 'object') return [];
  const entry = object(value);
  return ['name', 'ingredient', 'ingredients', 'text', 'instructions', 'steps', 'itemListElement', 'substitute', 'replacement', 'labelIngredients', 'allergens'].flatMap(key => componentText(entry[key], depth + 1));
}
const componentKeys = ['ingredients', 'recipeIngredient', 'ingredientNames', 'required', 'allergens', 'sauces', 'marinades', 'seasonings', 'garnishes', 'toppings', 'optional', 'optionalAdditions', 'substitutions', 'groceryItems', 'instructions', 'recipeInstructions', 'method', 'steps', 'cookingGuides', 'flavor'];
/** @param {unknown} recipe */
export function recipeSafetyInput(recipe) {
  const value = object(recipe);
  return { ingredients: componentKeys.flatMap(key => componentText(value[key])) };
}
function expand(values) {
  const rules = values.flatMap(strings).map(normalize), terms = new Set();
  for (const rule of rules) {
    const cleaned = rule.replace(/^(?:no|avoid|without|absolutely no)\s+/, '').replace(/(?:-free| allergy| allergies| intolerance)$/g, '').trim();
    let group = Object.keys(groups).find(key => key === cleaned || (key === 'nuts' && /^(?:nut|tree nuts?|nut-free)$/.test(cleaned)) || (key === 'gluten' && /^(?:celiac|coeliac)$/.test(cleaned)) || (key === 'dairy' && cleaned === 'lactose'));
    if (!group) group = Object.keys(groups).find(key => groups[key].some(term => cleaned === term || cleaned === `${term}s`));
    if (group) { terms.add(group); groups[group].forEach(term => terms.add(term)); }
    else if (cleaned && !reviewMedical.has(rule)) terms.add(({onions:'onion',tomatoes:'tomato',mushrooms:'mushroom',olives:'olive'})[cleaned] || cleaned);
  }
  return terms;
}
function dietaryTerms(style) {
  const terms = new Set();
  const add = list => list.forEach(term => terms.add(term));
  if (['vegan', 'whole-food plant-based'].includes(style)) add(animal);
  if (['vegetarian', 'lacto-vegetarian', 'ovo-vegetarian', 'lacto-ovo vegetarian', 'hindu vegetarian'].includes(style)) add([...meat, ...seafood]);
  if (style === 'lacto-vegetarian') add(groups.egg);
  if (style === 'ovo-vegetarian') add(groups.dairy);
  if (style === 'pescatarian') add(meat);
  if (style === 'carnivore') add(plants);
  if (style === 'carnivore + fruit') add(nonFruitPlants);
  // The user-facing style explicitly includes fruit; fruit must remain allowed
  // in recipes, grocery validation, and substitutions for that variation.
  if (style === 'carnivore + fruit') fruits.forEach(term => terms.delete(term));
  if (style === 'paleo') add([...groups.dairy, ...groups.gluten, 'rice', 'oat', 'corn', 'bean', 'lentil', 'chickpea', 'soy', 'tofu', 'tempeh', 'sugar']);
  return terms;
}
/** @param {unknown} raw */
export function restrictionPolicy(raw) {
  const profile = restrictionProfileFromState(raw), people = [profile, ...profile.householdMembers];
  const allergy = expand(people.flatMap(person => [...person.allergies, ...person.medicalRestrictions]));
  const religious = new Set(), dietary = new Set();
  for (const person of people) {
    for (const rawRule of person.religiousRules) {
      const rule = normalize(rawRule);
      if (['halal', 'kosher', 'no pork'].includes(rule)) groups.pork.forEach(term => religious.add(term));
      if (['halal', 'no alcohol'].includes(rule)) groups.alcohol.forEach(term => religious.add(term));
      if (rule === 'kosher') [...groups.shellfish, 'catfish', 'shark', 'eel'].forEach(term => religious.add(term));
      if (['no beef', 'hindu vegetarian'].includes(rule)) groups.beef.forEach(term => religious.add(term));
      if (rule === 'hindu vegetarian') [...meat, ...seafood].forEach(term => religious.add(term));
    }
    dietaryTerms(normalize(person.eatingStyle)).forEach(term => dietary.add(term));
    expand(person.hardDietaryRules).forEach(term => dietary.add(term));
    // Only explicit simple ingredient rules can be interpreted without guessing.
    for (const rule of strings(person.customDietRule))
      if (/^(?:no|avoid|without)\s+[\w -]+$|^[\w -]+-free$/i.test(rule)) expand([rule]).forEach(term => dietary.add(term));
  }
  return [
    { level: 1, kind: 'allergy-or-medical', terms: allergy },
    { level: 2, kind: 'religious', terms: religious },
    { level: 3, kind: 'hard-dietary', terms: dietary },
    { level: 4, kind: 'absolute-refusal', terms: expand(people.flatMap(person => person.absoluteDislikes)) },
    { level: 5, kind: 'dislike', terms: expand(people.flatMap(person => person.dislikes)) },
  ];
}
/** Remove only explicit alternative noun phrases, not an entire ingredient line.
 * Allergy checks remain independent (e.g. cashew vegan cheese is still a nut).
 * @param {string} text @param {string} term */
function matches(text, term) {
  let checked = text.replace(new RegExp(`\\b${escape(term)}-free\\b`, 'g'), ' alternative ');
  if (groups.dairy.includes(term)) {
    checked = checked.replace(/\b(?:coconut|oat|almond|soy|soya|rice|pea|cashew|hemp)\s+(?:milk|cream|yogurt|yoghurt|butter)\b/g, ' alternative ');
    checked = checked.replace(/\b(?:vegan|plant-based|dairy-free)\s+(?:(?:cottage|cream)\s+)?(?:milk|cream|cheese|butter|yogurt|yoghurt|parmesan|cheddar|mozzarella|feta|ricotta|paneer)\b/g, ' alternative ');
  }
  if (meat.includes(term) || seafood.includes(term)) checked = checked.replace(/\b(?:vegan|plant-based)\s+(?:(?:ground|smoked)\s+)?(?:chicken|turkey|beef|pork|ham|bacon|sausage|chorizo|fish|tuna)\b/g, ' alternative ');
  if (groups.gluten.includes(term) && !['wheat', 'barley', 'rye', 'malt', 'semolina', 'seitan'].includes(term)) checked = checked.replace(/\bgluten-free\s+(?:(?:rice|corn|almond|chickpea|oat|coconut)\s+)?(?:flour|bread|breadcrumbs|pasta|couscous|soy sauce)\b/g, ' alternative ');
  return contains(checked, term);
}
/** @param {unknown} recipe @param {unknown} rawProfile */
export function validateRecipe(recipe, rawProfile) {
  const components = recipeSafetyInput(recipe).ingredients.map(normalize);
  const profile = restrictionProfileFromState(rawProfile), people = [profile, ...profile.householdMembers];
  const violations = [];
  for (const group of restrictionPolicy(profile))
    for (const term of group.terms)
      if (term && components.some(text => matches(text, term))) violations.push({ term, level: group.level, kind: group.kind });
  const notices = [];
  if (components.some(text => text.includes('flow-uninspectable-component'))) notices.push('A recipe component could not be inspected. Review or simplify it before using this recipe.');
  if (people.some(person => person.allergies.length > 0) && components.some(text => /\b(?:sauce|dressing|seasoning blend|spice blend|broth|stock|pancake mix|protein powder|flavoring|flavouring)\b/.test(text)))
    notices.push('Review the full product ingredient labels for sauces, blends, and prepared components. An ingredient name cannot establish allergy safety or cross-contact risk.');
  const rules = people.flatMap(person => person.religiousRules).map(normalize);
  for (const standard of ['halal', 'kosher']) {
    if (!rules.includes(standard)) continue;
    const certificationTerms = standard === 'halal'
      ? [...meat, 'broth', 'stock', 'gelatin', 'gelatine', 'cheese', 'rennet', 'sauce', 'flavoring', 'flavouring']
      : [...meat, ...groups.dairy, 'broth', 'stock', 'gelatin', 'gelatine', 'sauce'];
    if (components.some(text => certificationTerms.some(term => matches(text, term))))
      notices.push(`Verify ${standard} certification of the specific products before using this recipe. Ingredient names alone cannot confirm certification.`);
    if (standard === 'kosher' && components.some(text => meat.some(term => matches(text, term))) && components.some(text => groups.dairy.some(term => matches(text, term))))
      violations.push({ term: 'meat and dairy combined', level: 2, kind: 'religious' });
  }
  for (const person of people) {
    const style = normalize(person.eatingStyle);
    if (style && !knownStyles.has(style)) notices.push('Review the custom eating style before generating compatible recipes.');
    for (const rule of person.medicalRestrictions)
      if (reviewMedical.has(normalize(rule))) notices.push(`“${rule}” needs individualized ingredient/recipe review. Flow does not infer medical nutrient or texture requirements.`);
    for (const rule of person.religiousRules)
      if (!['halal', 'kosher', 'hindu vegetarian', 'no beef', 'no pork', 'no alcohol'].includes(normalize(rule))) notices.push(`Confirm how to apply “${rule}” before using a recipe.`);
    for (const rule of strings(person.customDietRule))
      if (!/^(?:no|avoid|without)\s+[\w -]+$|^[\w -]+-free$/i.test(rule)) notices.push(`Confirm the ingredient exclusions for “${rule}” before using a recipe.`);
  }
  const unique = [...new Map(violations.map(item => [`${item.kind}:${item.term}`, item])).values()].sort((a, b) => a.level - b.level);
  return { allowed: unique.length === 0 && notices.length === 0,
    violations: unique.map(item => item.term), details: unique,
    requiresReview: notices.length > 0, notices: [...new Set(notices)] };
}
export function collectHardRestrictions(profile) {
  return new Set(restrictionPolicy(profile).slice(0, 4).flatMap(group => [...group.terms]));
}
