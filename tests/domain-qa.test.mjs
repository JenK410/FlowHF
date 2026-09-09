import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateNutritionTargets,
  reconcileMacros,
  scaleQuantity,
  scaleRecipe,
  validateManualTargets,
  validateRecipe,
} from "../lib/nutrition-domain.mjs";

const sexes = ["Woman", "Man", "Prefer not to say"],
  heights = [58, 66, 78],
  weights = [95, 175, 420],
  activities = ["sedentary", "moderate", "high"],
  goals = [
    "slow-loss",
    "loss",
    "safe-aggressive-loss",
    "maintain",
    "recomposition",
    "gain",
    "performance",
  ];
let matrixCases = 0;
for (const sex of sexes)
  for (const height of heights)
    for (const weight of weights)
      for (const activity of activities)
        for (const goal of goals) {
          matrixCases++;
          const input = {
            sex,
            age: 38,
            height,
            heightUnit: "in",
            weight,
            weightUnit: "lb",
            activity,
            workActivity: activity === "high" ? "manual-labor" : "seated",
            exerciseActivity: activity === "high" ? "hard" : "light",
            goal,
            bodyComposition: weight > 250 ? "high-muscle" : undefined,
          };
          const result = calculateNutritionTargets(input);
          assert.ok(result.calories >= 1200 && result.calories <= 6000);
          assert.ok(result.protein > 0 && result.fat > 0 && result.carbs >= 0);
          assert.ok(reconcileMacros(result).valid);
          assert.equal(result.source, "flow-recommended");
        }
test("combinatorial nutrition matrix covers sex, size, activity, and goals", () =>
  assert.equal(matrixCases, 567));
test("metric and imperial inputs agree", () => {
  const a = calculateNutritionTargets({
      sex: "Woman",
      age: 30,
      weight: 154,
      weightUnit: "lb",
      height: 66,
      heightUnit: "in",
      activity: "moderate",
      goal: "maintain",
    }),
    b = calculateNutritionTargets({
      sex: "Woman",
      age: 30,
      weight: 69.853,
      weightUnit: "kg",
      height: 167.64,
      heightUnit: "cm",
      activity: "moderate",
      goal: "maintain",
    });
  assert.ok(Math.abs(a.calories - b.calories) <= 10);
});
test("manual targets are preserved and distinguished", () => {
  const manual = { calories: 2000, protein: 150, carbs: 200, fat: 67 };
  const result = calculateNutritionTargets({ manualTargets: manual });
  assert.equal(result.source, "user-entered");
  assert.equal(result.calories, 2000);
  assert.equal(result.protein, 150);
  assert.throws(
    () =>
      validateManualTargets({ calories: 500, protein: 20, carbs: 20, fat: 20 }),
    /professional review/,
  );
});
test("impossible adult inputs are rejected", () => {
  assert.throws(
    () =>
      calculateNutritionTargets({
        sex: "Woman",
        age: 500,
        weight: 100,
        weightUnit: "lb",
        height: 61,
        heightUnit: "in",
        activity: "sedentary",
        goal: "maintain",
      }),
    /Age/,
  );
  assert.throws(
    () =>
      calculateNutritionTargets({
        sex: "Man",
        age: 20,
        weight: 10,
        weightUnit: "kg",
        height: 180,
        heightUnit: "cm",
      }),
    /Weight/,
  );
  assert.throws(() => scaleQuantity(1, 0, 4));
});
test("restriction precedence reaches hidden and optional components", () => {
  const profile = {
    allergies: "peanuts, shellfish",
    religiousRules: ["Halal"],
    medicalRestrictions: ["Dairy-free"],
    absoluteDislikes: ["onion"],
    dislikes: ["cilantro"],
  };
  const result = validateRecipe(
    {
      ingredients: ["chicken"],
      sauces: ["peanut sauce"],
      marinades: ["cooking wine"],
      seasonings: ["onion powder"],
      garnishes: ["cilantro"],
      optional: ["parmesan"],
      substitutions: ["bacon"],
      groceryItems: ["shrimp"],
    },
    profile,
  );
  assert.equal(result.allowed, false);
  assert.deepEqual(
    [...new Set(result.details.map((x) => x.level))],
    [1, 2, 4, 5],
  );
  assert.ok(result.violations.includes("peanut"));
  assert.ok(result.violations.includes("bacon"));
});
test("combined vegan gluten-free nut safety is enforced", () => {
  const profile = {
    eatingStyle: "Vegan",
    medicalRestrictions: ["Gluten-free"],
    allergies: "tree nuts",
  };
  for (const unsafe of ["whey protein", "honey", "wheat flour", "cashew cream"])
    assert.equal(
      validateRecipe({ ingredients: [unsafe] }, profile).allowed,
      false,
    );
  assert.equal(
    validateRecipe(
      { ingredients: ["chickpeas", "rice", "tomatoes"], seasonings: ["cumin"] },
      profile,
    ).allowed,
    true,
  );
});
test("household allergy overrides favorites", () => {
  const result = validateRecipe(
    { ingredients: ["rice noodles"], toppings: ["crushed peanuts"] },
    { favorites: ["pad thai"], householdMembers: [{ allergies: "peanut" }] },
  );
  assert.equal(result.allowed, false);
  assert.equal(result.details[0].level, 1);
});
test("serving scaling updates quantities and nutrients together", () => {
  const scaled = scaleRecipe(
    {
      servings: 2,
      ingredients: [
        { name: "rice", quantity: 0.5, unit: "cup" },
        { name: "chicken", quantity: 8, unit: "oz" },
      ],
      nutrition: { calories: 900, protein: 70, carbs: 90, fat: 20 },
    },
    6,
  );
  assert.equal(scaled.servingMultiplier, 3);
  assert.equal(scaled.ingredients[0].quantity, 1.5);
  assert.equal(scaled.ingredients[1].quantity, 24);
  assert.equal(scaled.nutrition.calories, 2700);
  assert.equal(scaled.nutrition.protein, 210);
});
