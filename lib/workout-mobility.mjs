export const MOBILITY_LEVELS = [
  "Full mobility",
  "Some limitations",
  "Chair preferred",
  "Bed-based",
];

const FULL = ["Full mobility"];
const LIMITED = ["Full mobility", "Some limitations"];
const CHAIR = ["Full mobility", "Some limitations", "Chair preferred"];
const BED = [
  "Full mobility",
  "Some limitations",
  "Chair preferred",
  "Bed-based",
];

// Eligibility is explicit. Constrained mobility modes never infer safety from an
// exercise name and never allow an unclassified catalog entry through.
export const EXERCISE_MOBILITY_SUPPORT = Object.freeze({
  "Forward water walking": LIMITED,
  "Backward water walking": LIMITED,
  "Standing hip abduction": LIMITED,
  "Water rows": LIMITED,
  "Water lat pull-downs": LIMITED,
  "Standing abdominal bracing": LIMITED,
  "Pool-wall flutter kicks": LIMITED,
  "Bed glute bridge": BED,
  "Bed heel slide": BED,
  "Side-lying leg lift on bed": BED,
  "Seated bed march": BED,
  "Chair sit-to-stand": LIMITED,
  "Seated chair row with band": CHAIR,
  "Chair-supported calf raise": LIMITED,
  "Seated knee extension": CHAIR,
  "Dumbbell goblet squat": FULL,
  "Dumbbell Romanian deadlift": FULL,
  "One-arm dumbbell row": LIMITED,
  "Dumbbell shoulder press": LIMITED,
  "Leg press machine": LIMITED,
  "Seated cable row": CHAIR,
  "Lat pull-down machine": CHAIR,
  "Chest press machine": CHAIR,
  "Resistance-band lateral walk": LIMITED,
  "Band chest press": CHAIR,
  "Band pull-apart": CHAIR,
  "Band glute kick-back": LIMITED,
  "Beginner pole-supported squat": LIMITED,
  "Pole-supported calf raise": LIMITED,
  "Pole-supported standing balance": LIMITED,
  "Pole walk-around": FULL,
  "Cat-cow mobility": LIMITED,
  "Child's pose": LIMITED,
  "Hip flexor stretch": LIMITED,
  "Seated hamstring stretch": CHAIR,
  "Standing thoracic rotation": LIMITED,
  "Ankle mobility rock": LIMITED,
  "Wall angel": LIMITED,
  "Dance side step": LIMITED,
  "Dance knee lift": LIMITED,
  "Low-impact grapevine": FULL,
  "Standing overhead reach": LIMITED,
  "Floor bird dog": LIMITED,
  "Floor dead bug": LIMITED,
  "Floor clamshell": LIMITED,
  "Modified knee push-up": LIMITED,
  "Bodyweight squat": FULL,
  "Standing wall push-up": LIMITED,
});

export function mobilitySupportForExercise(name) {
  return EXERCISE_MOBILITY_SUPPORT[name] || FULL;
}

export function isExerciseCompatibleWithMobility(name, mobilityLevel) {
  if (!mobilityLevel || mobilityLevel === "Full mobility") return true;
  const support = EXERCISE_MOBILITY_SUPPORT[name];
  return Boolean(support?.includes(mobilityLevel));
}

export function mobilityFallbackNames(mobilityLevel) {
  if (mobilityLevel === "Bed-based") {
    return Object.keys(EXERCISE_MOBILITY_SUPPORT).filter((name) =>
      EXERCISE_MOBILITY_SUPPORT[name].includes("Bed-based"),
    );
  }
  if (mobilityLevel === "Chair preferred") {
    return Object.keys(EXERCISE_MOBILITY_SUPPORT).filter((name) =>
      EXERCISE_MOBILITY_SUPPORT[name].includes("Chair preferred"),
    );
  }
  if (mobilityLevel === "Some limitations") {
    return Object.keys(EXERCISE_MOBILITY_SUPPORT).filter((name) =>
      EXERCISE_MOBILITY_SUPPORT[name].includes("Some limitations"),
    );
  }
  return Object.keys(EXERCISE_MOBILITY_SUPPORT);
}

export function constrainExerciseNamesForMobility(
  candidateNames,
  mobilityLevel = "Full mobility",
) {
  if (mobilityLevel === "Full mobility") return [...new Set(candidateNames)];
  const eligible = [...new Set(candidateNames)].filter((name) =>
    isExerciseCompatibleWithMobility(name, mobilityLevel),
  );
  return eligible.length ? eligible : mobilityFallbackNames(mobilityLevel);
}

export function mobilityPlanLabel(mobilityLevel, selectedEnvironment) {
  if (mobilityLevel === "Bed-based") return "Bed-supported";
  if (mobilityLevel === "Chair preferred") return "Chair-supported";
  return selectedEnvironment || "Home";
}
