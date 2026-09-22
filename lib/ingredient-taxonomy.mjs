const aliases = new Map([
  ['cannenelli beans','cannellini beans'], ['cannelleni beans','cannellini beans'],
  ['cannelini beans','cannellini beans'], ['garbanzo beans','chickpeas'],
]);
export function normalizeIngredient(value) {
  const text=String(value || '').trim().toLowerCase().replace(/\s+/g,' ');
  for(const [alias,canonical] of aliases) if(text.includes(alias)) return text.replace(alias,canonical);
  return text;
}
/** @type {Array<[string, RegExp]>} */
const rules=[
  ['Seasoning/spice', /\b(lemon pepper|red pepper flakes|chili flakes|pepper flakes|salt|black pepper|white pepper|ground pepper|paprika|cumin|oregano|thyme|rosemary|basil|parsley|cilantro|coriander|turmeric|cayenne|chili powder|garlic powder|onion powder|ground ginger|allspice|cinnamon|nutmeg|cloves|seasoning|spice|herbs?|extract|vanilla|bouillon|stock powder)\b/],
  ['Sauce', /\b(sauce|gravy|broth|stock|marinade|dressing|pesto|salsa|coconut aminos)\b/],
  ['Condiment', /\b(vinegar|mustard|ketchup|mayonnaise|relish|lemon juice|lime juice|syrup|honey)\b/],
  ['Fat', /\b(oil|butter|ghee|lard|shortening)\b/],
  ['Prepared food', /\b(pizza|sandwich|burrito|lasagna|casserole)\b/],
  ['Legume', /\b(beans?|lentils?|chickpeas?|split peas)\b/],
  ['Protein', /\b(chicken|turkey|beef|pork|ham|chorizo|pepperoni|tuna|salmon|fish|shrimp|eggs?|tofu|tempeh|seitan)\b/],
  ['Grain/starch', /\b(rice|quinoa|couscous|potatoes?|sweet potatoes?|bread|english muffins?|bagels?|buns?|tortillas?|wraps?|pita|pasta|spaghetti|macaroni|noodles?|oats?|oatmeal|barley)\b/],
  ['Vegetable', /\b(broccoli|carrots?|green beans?|spinach|bell peppers?|red peppers?|green peppers?|yellow peppers?|peas|corn|cabbage|kale|lettuce|tomatoes?|zucchini|vegetables?|onions?|garlic|mushrooms?|cucumber)\b/],
  ['Fruit', /\b(bananas?|apples?|berries|strawberries|blueberries|peaches|mango|pineapple|grapes?|fruit|oranges?|lemons?|limes?)\b/],
  ['Dairy/alternative', /\b(cheese|cheddar|mozzarella|provolone|swiss|milk|yogurt|cream)\b/],
  ['Beverage', /\b(coffee|tea|juice|water|soda)\b/],
  ['Snack', /\b(chips|crackers|popcorn|candy)\b/],
];
export function ingredientCategory(value) {
  const text=normalizeIngredient(value);
  // Green beans are vegetables, not a dry/canned legume meal protein.
  if (/\bgreen beans?\b/.test(text) && !/sauce|seasoning|powder/.test(text)) return 'Vegetable';
  return rules.find(([,pattern])=>pattern.test(text))?.[0] || 'Unclassified';
}
export function isFlavorIngredient(value) {
  return ['Seasoning/spice','Sauce','Condiment','Fat'].includes(ingredientCategory(value));
}
