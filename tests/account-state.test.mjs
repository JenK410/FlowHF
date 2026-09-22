import test from "node:test";
import assert from "node:assert/strict";
import {
  accountBootstrapView,
  dedupeCheckins,
  hasCheckinForDay,
  persistedAccountState,
} from "../lib/account-state.mjs";

test("authenticated state is rebound to the verified account only", () => {
  const original = {
    profileId: "user-a",
    accountEmail: "a@example.test",
    goal: "A",
  };
  const hydrated = persistedAccountState(original, {
    userId: "user-b",
    email: "b@example.test",
  });
  assert.equal(hydrated.profileId, "user-b");
  assert.equal(hydrated.accountEmail, "b@example.test");
  assert.equal(hydrated.goal, "A");
});

test("cleared optional goal weight survives a persistence round trip", () => {
  const state = persistedAccountState({
    goalWeight: null,
    mealPrefs: { goalWeight: null, householdAdults: 3, allergies: "peanut" },
  });
  const restored = JSON.parse(JSON.stringify(state));
  assert.equal(restored.goalWeight, null);
  assert.equal(restored.mealPrefs.goalWeight, null);
  assert.equal(restored.mealPrefs.householdAdults, 3);
  assert.equal(restored.mealPrefs.allergies, "peanut");
});

test("resume-later workout performance survives a persistence round trip", () => {
  const partialWorkout = {
    id: "partial-1",
    workoutId: "workout-1",
    activeSeconds: 42,
    exerciseIndex: 1,
    setNumber: 2,
    repsCompleted: 7,
    performances: [{ exerciseName: "Row", setNumber: 1, reps: 10 }],
  };
  const restored = JSON.parse(
    JSON.stringify(persistedAccountState({ partialWorkout })),
  );
  assert.deepEqual(restored.partialWorkout, partialWorkout);
});

test("completed workouts persist exactly once and rehydrate derived stats", () => {
  const session = {
    id: "session-1",
    status: "completed",
    activeSeconds: 125,
    startedAt: '2026-09-15T10:00:00Z', completedAt: '2026-09-15T10:03:00Z',
    performances: [{exerciseName:'Water rows',setNumber:1,reps:10,recordedAt:'2026-09-15T10:01:00Z'}],
  };
  const state = persistedAccountState({
    workoutSessions: [session, { ...session }],
    completed: 99,
    minutes: 999,
  });
  assert.equal(state.workoutSessions.length, 1);
  assert.equal(state.completed, 1);
  assert.equal(state.minutes, 2);
});

test("same-day check-ins are handled deterministically", () => {
  const first = { date: "2026-09-15T08:00:00.000Z", score: 4, energy: 5 };
  const duplicate = { date: "2026-09-15T20:00:00.000Z", score: 8, energy: 8 };
  assert.deepEqual(dedupeCheckins([first, duplicate]), [first]);
  assert.equal(
    hasCheckinForDay([first], new Date("2026-09-15T22:00:00.000Z")),
    true,
  );
});

test("bootstrap failure is recoverable instead of blank", () => {
  assert.equal(accountBootstrapView("loading"), "loading");
  assert.equal(accountBootstrapView("error"), "recoverable-error");
  assert.equal(accountBootstrapView("ready"), "ready");
});

test("subscription state is never accepted from persisted account JSON", () => {
  const state = persistedAccountState({
    subscriptionStatus: "active",
    subscriptionAccess: "qa",
    goal: "Maintain",
  });
  assert.equal(state.subscriptionStatus, undefined);
  assert.equal(state.subscriptionAccess, undefined);
  assert.equal(state.goal, "Maintain");
});
