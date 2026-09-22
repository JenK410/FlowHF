import assert from "node:assert/strict";
import test from "node:test";

import {
  EXERCISE_MOBILITY_SUPPORT,
  constrainExerciseNamesForMobility,
  isExerciseCompatibleWithMobility,
  mobilityPlanLabel,
} from "../lib/workout-mobility.mjs";

const gym = [
  "Dumbbell goblet squat",
  "Dumbbell Romanian deadlift",
  "One-arm dumbbell row",
  "Dumbbell shoulder press",
  "Leg press machine",
  "Seated cable row",
  "Lat pull-down machine",
  "Chest press machine",
];

test("full mobility preserves the existing Gym and Dumbbells candidates", () => {
  assert.deepEqual(constrainExerciseNamesForMobility(gym, "Full mobility"), gym);
  assert.equal(mobilityPlanLabel("Full mobility", "Gym"), "Gym");
});

test("bed-based generation rejects every incompatible gym candidate", () => {
  const result = constrainExerciseNamesForMobility(gym, "Bed-based");
  assert.ok(result.length > 0);
  assert.ok(result.every((name) => isExerciseCompatibleWithMobility(name, "Bed-based")));
  assert.ok(result.every((name) => EXERCISE_MOBILITY_SUPPORT[name].includes("Bed-based")));
  assert.ok(result.every((name) => !/standing|squat|rdl|romanian|leg press|cable|machine/i.test(name)));
  assert.equal(mobilityPlanLabel("Bed-based", "Gym"), "Bed-supported");
});

test("chair-preferred generation excludes unsupported standing and floor transitions", () => {
  const candidates = [
    ...gym,
    "Bodyweight squat",
    "Floor bird dog",
    "Seated chair row with band",
    "Seated knee extension",
  ];
  const result = constrainExerciseNamesForMobility(candidates, "Chair preferred");
  assert.ok(result.length > 0);
  assert.ok(result.every((name) => isExerciseCompatibleWithMobility(name, "Chair preferred")));
  assert.ok(!result.includes("Bodyweight squat"));
  assert.ok(!result.includes("Floor bird dog"));
  assert.ok(result.includes("Seated chair row with band"));
  assert.equal(mobilityPlanLabel("Chair preferred", "Gym"), "Chair-supported");
});

test("some limitations materially constrains exercise eligibility", () => {
  const result = constrainExerciseNamesForMobility(gym, "Some limitations");
  assert.ok(result.length > 0);
  assert.ok(result.length < gym.length);
  assert.ok(!result.includes("Dumbbell goblet squat"));
  assert.ok(!result.includes("Dumbbell Romanian deadlift"));
  assert.ok(result.includes("Seated cable row"));
});

test("unknown exercises fail closed for constrained mobility modes", () => {
  assert.equal(isExerciseCompatibleWithMobility("Mystery jump", "Bed-based"), false);
  assert.equal(isExerciseCompatibleWithMobility("Mystery jump", "Chair preferred"), false);
  assert.equal(isExerciseCompatibleWithMobility("Mystery jump", "Some limitations"), false);
  assert.equal(isExerciseCompatibleWithMobility("Mystery jump", "Full mobility"), true);
});
