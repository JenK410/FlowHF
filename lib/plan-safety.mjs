import { toKg } from "./nutrition-domain.mjs";

export const WEIGHT_RANGE_KG = Object.freeze({ min: 30, max: 360 });
export const CUSTOM_MACRO_BOUNDS = Object.freeze({
  protein: { min: 20, max: 400 },
  carbs: { min: 0, max: 800 },
  fat: { min: 20, max: 300 },
  calories: { min: 800, max: 8000 },
});

const result = (valid, message = null, code = null) => ({
  valid,
  message,
  code,
});

export function validateWeight(value, unit, label = "Weight") {
  if (value === undefined || value === null || value === "") return result(true);
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0)
    return result(false, `${label} must be greater than zero.`, "invalid-weight");
  if (unit !== "lb" && unit !== "kg")
    return result(false, `Choose a unit for ${label.toLowerCase()}.`, "missing-unit");
  const kg = toKg(numeric, unit);
  if (kg < WEIGHT_RANGE_KG.min || kg > WEIGHT_RANGE_KG.max)
    return result(
      false,
      `${label} must be within Flow’s supported adult range of 30–360 kg (66–794 lb).`,
      "unsupported-weight",
    );
  return result(true);
}

export function validateCustomMacros(macros) {
  const values = {
    protein: macros?.protein,
    carbs: macros?.carbs,
    fat: macros?.fat,
  };
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === "")
      return result(false, `Enter a ${name} target.`, `missing-${name}`);
    const numeric = Number(value),
      bounds = CUSTOM_MACRO_BOUNDS[name];
    if (!Number.isFinite(numeric) || numeric < bounds.min || numeric > bounds.max)
      return result(
        false,
        `${name[0].toUpperCase()}${name.slice(1)} must be between ${bounds.min}g and ${bounds.max}g.`,
        `unsupported-${name}`,
      );
  }
  const calories =
    Number(values.protein) * 4 + Number(values.carbs) * 4 + Number(values.fat) * 9;
  if (
    calories < CUSTOM_MACRO_BOUNDS.calories.min ||
    calories > CUSTOM_MACRO_BOUNDS.calories.max
  )
    return result(
      false,
      `Those macros equal ${calories} calories, outside Flow’s 800–8,000 calorie review range. Revise them or use guided targets.`,
      "unsupported-macro-calories",
    );
  return { ...result(true), calories };
}

export function assessGoalTimeline({
  currentWeight,
  goalWeight,
  weightUnit,
  targetDate,
  now = new Date(),
}) {
  if (!currentWeight || !goalWeight || !targetDate) return result(true);
  const current = validateWeight(currentWeight, weightUnit, "Current weight");
  if (!current.valid) return current;
  const goal = validateWeight(goalWeight, weightUnit, "Goal weight");
  if (!goal.valid) return goal;
  const end = new Date(`${targetDate}T12:00:00`);
  if (!Number.isFinite(end.getTime()) || end.getTime() <= now.getTime())
    return result(false, "Choose a goal date in the future.", "invalid-goal-date");
  const weeks = (end.getTime() - now.getTime()) / 604800000;
  const currentKg = toKg(Number(currentWeight), weightUnit),
    goalKg = toKg(Number(goalWeight), weightUnit),
    weeklyKg = Math.abs(currentKg - goalKg) / weeks,
    losing = goalKg < currentKg,
    safeWeeklyKg = losing
      ? Math.min(1, currentKg * 0.01)
      : Math.min(0.5, currentKg * 0.005);
  if (weeklyKg > safeWeeklyKg)
    return result(
      false,
      `That date implies about ${weeklyKg.toFixed(2)} kg per week. Choose at least ${Math.ceil(Math.abs(currentKg - goalKg) / safeWeeklyKg)} weeks or discuss a personalized timeline with a qualified clinician.`,
      "unsafe-goal-pace",
    );
  return { ...result(true), weeklyKg, safeWeeklyKg };
}

const VARIABLE_MEDICAL_RULES = [
  "renal restrictions",
  "diabetes-aware",
  "low-sodium",
  "texture-modified diets",
];

export function validateMedicalNutrition(restrictions = [], clinicianGuidance = "") {
  const selected = restrictions.filter((item) =>
    VARIABLE_MEDICAL_RULES.includes(String(item).trim().toLowerCase()),
  );
  if (!selected.length) return result(true);
  if (!String(clinicianGuidance || "").trim())
    return result(
      false,
      `${selected.join(", ")} needs your clinician-provided food or nutrient instructions before Flow can personalize meals. Flow will not invent condition-specific targets.`,
      "clinician-guidance-required",
    );
  return { ...result(true), medicallyVariable: selected };
}

export function validatePlanSafety(input) {
  const current = validateWeight(input.weight, input.weightUnit, "Current weight");
  if (!current.valid) return current;
  const goal = validateWeight(input.goalWeight, input.weightUnit, "Goal weight");
  if (!goal.valid) return goal;
  if (input.macroApproach === "custom") {
    const macros = validateCustomMacros({
      protein: input.customProtein,
      carbs: input.customCarbs,
      fat: input.customFat,
    });
    if (!macros.valid) return macros;
  }
  const timeline = assessGoalTimeline({
    currentWeight: input.weight,
    goalWeight: input.goalWeight,
    weightUnit: input.weightUnit,
    targetDate: input.targetDate,
    now: input.now,
  });
  if (!timeline.valid) return timeline;
  return validateMedicalNutrition(
    input.medicalRestrictions,
    input.clinicianNutritionGuidance,
  );
}
