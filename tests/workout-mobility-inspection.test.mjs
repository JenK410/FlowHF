import assert from "node:assert/strict";
import test from "node:test";

import {
  EXERCISE_MOBILITY_SUPPORT,
  constrainExerciseNamesForMobility,
  isExerciseCompatibleWithMobility,
  mobilityPlanLabel,
} from "../lib/workout-mobility.mjs";

const gymCandidates = [
  "Dumbbell goblet squat",
  "Dumbbell Romanian deadlift",
  "One-arm dumbbell row",
  "Dumbbell shoulder press",
  "Leg press machine",
  "Seated cable row",
  "Lat pull-down machine",
  "Chest press machine",
];

const mobilityStates = [
  "Full mobility",
  "Some limitations",
  "Chair preferred",
  "Bed-based",
];

function inspectFirstWorkout(mobilityLevel) {
  const eligible = constrainExerciseNamesForMobility(
    gymCandidates,
    mobilityLevel,
  );
  const firstWorkout = eligible.slice(0, Math.min(6, eligible.length));
  return {
    mobilityLevel,
    title: `${mobilityPlanLabel(mobilityLevel, "Gym")} Flow 1`,
    exercises: firstWorkout.map((name) => ({
      name,
      sets: 3,
      reps: 12,
      mobilitySupport: EXERCISE_MOBILITY_SUPPORT[name],
    })),
    filteredOut: gymCandidates.filter((name) => !eligible.includes(name)),
    usedCompatibleFallback: eligible.every((name) =>
      isExerciseCompatibleWithMobility(name, mobilityLevel),
    ),
  };
}

test("controlled first-workout mobility inspection", (t) => {
  const observations = Object.fromEntries(
    mobilityStates.map((state) => [state, inspectFirstWorkout(state)]),
  );

  assert.deepEqual(
    observations["Full mobility"].exercises.map(({ name }) => name),
    gymCandidates.slice(0, 6),
  );

  assert.ok(observations["Some limitations"].filteredOut.length > 0);
  assert.ok(
    !observations["Some limitations"].exercises.some(({ name }) =>
      /goblet squat|romanian deadlift/i.test(name),
    ),
  );

  assert.ok(
    observations["Chair preferred"].exercises.every(({ mobilitySupport }) =>
      mobilitySupport.includes("Chair preferred"),
    ),
  );
  assert.ok(
    observations["Chair preferred"].exercises.every(
      ({ name }) => !/standing|floor|squat|romanian deadlift/i.test(name),
    ),
  );

  assert.ok(
    observations["Bed-based"].exercises.every(({ mobilitySupport }) =>
      mobilitySupport.includes("Bed-based"),
    ),
  );
  assert.ok(
    observations["Bed-based"].exercises.every(
      ({ name }) =>
        !/standing|squat|romanian deadlift|rdl|leg press|cable|machine/i.test(
          name,
        ),
    ),
  );

  for (const constrained of mobilityStates.slice(1)) {
    assert.equal(
      isExerciseCompatibleWithMobility("Unclassified exercise", constrained),
      false,
    );
  }

  t.diagnostic(`MOBILITY_INSPECTION=${JSON.stringify(observations)}`);
});
