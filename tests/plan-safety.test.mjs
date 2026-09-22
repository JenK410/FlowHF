import assert from "node:assert/strict";
import test from "node:test";

import {
  assessGoalTimeline,
  validateCustomMacros,
  validateMedicalNutrition,
  validatePlanSafety,
  validateWeight,
} from "../lib/plan-safety.mjs";

test("current and goal weights enforce supported adult bounds", () => {
  assert.equal(validateWeight(0, "lb", "Current weight").valid, false);
  assert.equal(validateWeight(2000, "lb", "Current weight").valid, false);
  assert.equal(validateWeight(180, "lb", "Current weight").valid, true);
  assert.equal(validateWeight(-1, "kg", "Goal weight").valid, false);
  assert.equal(validateWeight(1000, "kg", "Goal weight").valid, false);
  assert.equal(validateWeight(75, "kg", "Goal weight").valid, true);
});

test("custom macros reject blanks, negatives, and extreme values", () => {
  assert.equal(validateCustomMacros({}).valid, false);
  assert.equal(
    validateCustomMacros({ protein: -1, carbs: 200, fat: 60 }).valid,
    false,
  );
  assert.equal(
    validateCustomMacros({ protein: 10000, carbs: 200, fat: 60 }).valid,
    false,
  );
  assert.equal(
    validateCustomMacros({ protein: 150, carbs: 200, fat: 70 }).valid,
    true,
  );
});

test("impossible next-day weight loss is intercepted", () => {
  const result = assessGoalTimeline({
    currentWeight: 250,
    goalWeight: 150,
    weightUnit: "lb",
    targetDate: "2026-09-16",
    now: new Date("2026-09-15T12:00:00"),
  });
  assert.equal(result.valid, false);
  assert.equal(result.code, "unsafe-goal-pace");
});

test("ordinary realistic goal timeline is accepted", () => {
  assert.equal(
    assessGoalTimeline({
      currentWeight: 200,
      goalWeight: 185,
      weightUnit: "lb",
      targetDate: "2027-01-15",
      now: new Date("2026-09-15T12:00:00"),
    }).valid,
    true,
  );
});

test("medically variable restrictions require clinician instructions", () => {
  const missing = validateMedicalNutrition(["Renal restrictions"], "");
  assert.equal(missing.valid, false);
  assert.equal(missing.code, "clinician-guidance-required");
  assert.equal(
    validateMedicalNutrition(
      ["Renal restrictions"],
      "Use the sodium and potassium limits provided by my renal dietitian.",
    ).valid,
    true,
  );
  assert.equal(validateMedicalNutrition([], "").valid, true);
  assert.equal(validateMedicalNutrition(["Gluten-free"], "").valid, true);
});

test("the authoritative plan gate combines every safety rule", () => {
  assert.equal(
    validatePlanSafety({
      weight: 170,
      goalWeight: 160,
      weightUnit: "lb",
      macroApproach: "custom",
      customProtein: 140,
      customCarbs: 190,
      customFat: 65,
      targetDate: "2027-01-15",
      now: new Date("2026-09-15T12:00:00"),
      medicalRestrictions: [],
    }).valid,
    true,
  );
  assert.equal(
    validatePlanSafety({
      weight: 170,
      weightUnit: "lb",
      macroApproach: "custom",
      customProtein: 10000,
      customCarbs: 190,
      customFat: 65,
    }).valid,
    false,
  );
});
