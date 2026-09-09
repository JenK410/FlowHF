const activityFactors = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
  high: 1.9,
};
const workAdjustments = {
  seated: 0,
  standing: 0.04,
  "light-labor": 0.08,
  "manual-labor": 0.14,
};
const exerciseAdjustments = {
  none: 0,
  light: 0.02,
  moderate: 0.05,
  hard: 0.08,
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const toKg = (value, unit) =>
  unit === "kg" ? value : value / 2.2046226218;
export const toCm = (value, unit) => (unit === "cm" ? value : value * 2.54);
export function reconcileMacros({ calories, protein, carbs, fat }) {
  const fromMacros = Number(protein) * 4 + Number(carbs) * 4 + Number(fat) * 9,
    tolerance = Math.max(50, Number(calories) * 0.12);
  return {
    fromMacros,
    difference: Math.abs(Number(calories) - fromMacros),
    valid: Math.abs(Number(calories) - fromMacros) <= tolerance,
  };
}
export function validateManualTargets(targets) {
  if (!targets) return null;
  for (const key of ["calories", "protein", "carbs", "fat"])
    if (!Number.isFinite(Number(targets[key])) || Number(targets[key]) < 0)
      throw new RangeError(`Manual ${key} must be zero or greater.`);
  if (Number(targets.calories) < 800 || Number(targets.calories) > 8000)
    throw new RangeError(
      "Manual calories require professional review outside 800–8,000 calories.",
    );
  const reconciliation = reconcileMacros(targets);
  return {
    ...targets,
    source: "user-entered",
    reconciliation,
    warning: reconciliation.valid
      ? null
      : "Macro calories do not closely match the entered calorie target. Flow preserved the manual values for review.",
  };
}
export function calculateNutritionTargets(input) {
  if (input.manualTargets) return validateManualTargets(input.manualTargets);
  const age = Number(input.age),
    weightKg = toKg(Number(input.weight), input.weightUnit),
    heightCm = toCm(Number(input.height), input.heightUnit);
  if (!Number.isFinite(age) || age < 18 || age > 100)
    throw new RangeError("Age must be between 18 and 100.");
  if (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 360)
    throw new RangeError("Weight is outside the supported adult range.");
  if (!Number.isFinite(heightCm) || heightCm < 120 || heightCm > 230)
    throw new RangeError("Height is outside the supported adult range.");
  const sexOffset =
      input.sex === "Man" ? 5 : input.sex === "Woman" ? -161 : -78,
    bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + sexOffset,
    base = activityFactors[input.activity] || activityFactors.moderate,
    factor = clamp(
      base +
        (workAdjustments[input.workActivity] || 0) +
        (exerciseAdjustments[input.exerciseActivity] || 0),
      1.2,
      2.05,
    ),
    tdee = bmr * factor,
    goal = input.goal || "maintain",
    change =
      goal === "safe-aggressive-loss" || goal === "aggressive-loss"
        ? -Math.min(750, tdee * 0.25)
        : goal === "loss"
          ? -Math.min(500, tdee * 0.2)
          : goal === "slow-loss"
            ? -Math.min(300, tdee * 0.12)
            : goal === "gain" || goal === "weight-gain"
              ? Math.min(350, tdee * 0.12)
              : goal === "performance"
                ? Math.min(200, tdee * 0.06)
                : 0,
    floor = input.sex === "Man" ? 1500 : input.sex === "Woman" ? 1200 : 1350,
    ceiling = 6000,
    unbounded = tdee + change,
    calories = Math.round(clamp(unbounded, floor, ceiling) / 10) * 10,
    explanation = [];
  if (unbounded < floor)
    explanation.push(
      `The estimate fell below the ${floor}-calorie review boundary, so Flow capped it and recommends professional review.`,
    );
  if (unbounded > ceiling)
    explanation.push(
      `The estimate exceeded Flow’s ${ceiling}-calorie review boundary and was capped pending professional review.`,
    );
  if (
    input.bodyComposition === "muscular" ||
    input.bodyComposition === "high-muscle"
  )
    explanation.push(
      "Scale weight was not treated as body fat; muscular build was recorded separately from BMI.",
    );
  const proteinFactor =
      goal === "gain" || goal === "weight-gain" || goal === "recomposition"
        ? 1.8
        : goal.includes("loss")
          ? 1.6
          : goal === "performance"
            ? 1.7
            : 1.4,
    protein = Math.round(
      clamp(weightKg * proteinFactor, Math.min(70, weightKg * 1.2), 250),
    ),
    fat = Math.round(Math.max(weightKg * 0.7, (calories * 0.22) / 9)),
    carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4)),
    macroCalories = protein * 4 + carbs * 4 + fat * 9;
  return {
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    calories,
    protein,
    carbs,
    fat,
    fiber: Math.round((calories / 1000) * 14),
    sodium: null,
    potassium: null,
    macroCalories,
    explanation,
    method:
      "Mifflin-St Jeor estimate adjusted for separately reported daily and exercise activity",
    source: "flow-recommended",
  };
}
const aliases = {
  dairy: [
    "milk",
    "cream",
    "cheese",
    "butter",
    "yogurt",
    "whey",
    "casein",
    "ghee",
    "parmesan",
  ],
  gluten: [
    "wheat",
    "barley",
    "rye",
    "malt",
    "flour",
    "bread",
    "pasta",
    "soy sauce",
  ],
  egg: ["egg", "mayonnaise", "aioli", "meringue"],
  peanut: ["peanut", "groundnut", "arachis"],
  nuts: [
    "almond",
    "cashew",
    "walnut",
    "pecan",
    "pistachio",
    "hazelnut",
    "macadamia",
  ],
  shellfish: [
    "shrimp",
    "prawn",
    "crab",
    "lobster",
    "scallop",
    "clam",
    "mussel",
    "oyster",
  ],
  fish: [
    "fish",
    "salmon",
    "tuna",
    "cod",
    "tilapia",
    "sardine",
    "anchovy",
    "worcestershire",
  ],
  soy: ["soy", "tofu", "tempeh", "edamame", "miso", "tamari"],
  sesame: ["sesame", "tahini"],
  pork: ["pork", "ham", "bacon", "prosciutto", "pepperoni", "lard"],
  beef: ["beef", "steak", "veal", "gelatin"],
  alcohol: ["wine", "beer", "bourbon", "rum", "vodka", "cooking wine", "mirin"],
  animal: [
    "meat",
    "beef",
    "chicken",
    "turkey",
    "pork",
    "fish",
    "shellfish",
    "egg",
    "dairy",
    "milk",
    "cheese",
    "butter",
    "yogurt",
    "whey",
    "casein",
    "honey",
    "gelatin",
  ],
};
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  contains = (text, term) =>
    new RegExp(`\\b${escape(term)}(?:s|es)?\\b`, `i`).test(text),
  splitRules = (value) =>
    String(value || "")
      .split(/[,;\n]/)
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  expand = (rules) => {
    const banned = new Set(rules),
      raw = rules.join(" ");
    for (const [group, items] of Object.entries(aliases))
      if (
        raw.includes(group) ||
        raw.includes(`${group}-free`) ||
        raw.includes(`no ${group}`)
      )
        items.forEach((item) => banned.add(item));
    return banned;
  };
export function restrictionPolicy(profile) {
  const household = (profile.householdMembers || []).flatMap((m) => [
      ...splitRules(m.allergies),
      ...splitRules(m.medicalRestrictions),
      ...splitRules(m.absoluteDislikes),
    ]),
    allergy = expand([
      ...splitRules(profile.allergies),
      ...(profile.medicalRestrictions || []).flatMap(splitRules),
      ...household,
    ]),
    religious = expand((profile.religiousRules || []).flatMap(splitRules)),
    dietary = expand(
      [
        profile.eatingStyle,
        profile.customDietRule,
        ...(profile.hardDietaryRules || []),
      ].flatMap(splitRules),
    );
  if (religious.has("halal")) {
    aliases.pork.forEach((x) => religious.add(x));
    aliases.alcohol.forEach((x) => religious.add(x));
  }
  if (religious.has("kosher")) {
    aliases.pork.forEach((x) => religious.add(x));
    aliases.shellfish.forEach((x) => religious.add(x));
  }
  if (dietary.has("vegan") || dietary.has("whole-food plant-based"))
    aliases.animal.forEach((x) => dietary.add(x));
  if (dietary.has("vegetarian"))
    aliases.animal
      .filter(
        (x) =>
          ![
            "egg",
            "dairy",
            "milk",
            "cheese",
            "butter",
            "yogurt",
            "honey",
          ].includes(x),
      )
      .forEach((x) => dietary.add(x));
  if (dietary.has("pescatarian"))
    ["meat", "beef", "chicken", "turkey", "pork"].forEach((x) =>
      dietary.add(x),
    );
  const refusal = expand(
      [...(profile.absoluteDislikes || []), profile.extrasDisliked].flatMap(
        splitRules,
      ),
    ),
    dislike = expand((profile.dislikes || []).flatMap(splitRules));
  return [
    { level: 1, kind: "allergy-or-medical", terms: allergy },
    { level: 2, kind: "religious", terms: religious },
    { level: 3, kind: "hard-dietary", terms: dietary },
    { level: 4, kind: "absolute-refusal", terms: refusal },
    { level: 5, kind: "dislike", terms: dislike },
  ];
}
export function collectHardRestrictions(profile) {
  const set = new Set();
  for (const group of restrictionPolicy(profile).slice(0, 4))
    for (const term of group.terms) set.add(term);
  return set;
}
export function validateRecipe(recipe, profile) {
  const components = [
      ...(recipe.ingredients || []),
      ...(recipe.sauces || []),
      ...(recipe.marinades || []),
      ...(recipe.seasonings || []),
      ...(recipe.garnishes || []),
      ...(recipe.toppings || []),
      ...(recipe.optional || []),
      ...(recipe.substitutions || []),
      ...(recipe.groceryItems || []),
    ]
      .join(" ")
      .toLowerCase(),
    violations = [];
  for (const group of restrictionPolicy(profile))
    for (const term of group.terms)
      if (term.length > 2 && contains(components, term))
        violations.push({ term, level: group.level, kind: group.kind });
  const unique = [
    ...new Map(violations.map((v) => [`${v.kind}:${v.term}`, v])).values(),
  ].sort((a, b) => a.level - b.level);
  return {
    allowed: unique.length === 0,
    violations: unique.map((v) => v.term),
    details: unique,
  };
}
export function scaleQuantity(value, fromServings, toServings) {
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(fromServings) ||
    !Number.isFinite(toServings) ||
    fromServings <= 0 ||
    toServings < 1
  )
    throw new RangeError("Invalid serving quantity.");
  const scaled = (value * toServings) / fromServings;
  return scaled >= 10 ? Math.round(scaled) : Math.round(scaled * 8) / 8;
}
export function scaleRecipe(recipe, toServings) {
  const from = Number(recipe.servings);
  if (!Array.isArray(recipe.ingredients))
    throw new RangeError("Recipe ingredients are required.");
  return {
    ...recipe,
    servings: toServings,
    servingMultiplier: toServings / from,
    ingredients: recipe.ingredients.map((item) => ({
      ...item,
      quantity: scaleQuantity(Number(item.quantity), from, toServings),
    })),
    nutrition: recipe.nutrition
      ? Object.fromEntries(
          Object.entries(recipe.nutrition).map(([key, value]) => [
            key,
            Math.round(((Number(value) * toServings) / from) * 10) / 10,
          ]),
        )
      : null,
  };
}
