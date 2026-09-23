import {preserveWorkoutHistory, preserveCheckinHistory} from './history-preservation.mjs';
const transientKeys = new Set([
  "subscriptionStatus",
  "subscriptionTier",
  "subscriptionAccess",
  "subscriptionCheckedAt",
  "subscriptionCurrentPeriodEnd",
  "subscriptionCancelAtPeriodEnd",
  "subscriptionCancelAt",
  "lastReceipt",
]);

export function persistedAccountState(input = {}, identity = {}) {
  const source = input && typeof input === "object" ? input : {};
  const state = Object.fromEntries(
    Object.entries(source).filter(([key]) => !transientKeys.has(key)),
  );
  const history = preserveWorkoutHistory(state.workoutSessions, state.workoutHistoryReview || []);
  state.workoutSessions = history.records;
  state.workoutHistoryReview = history.review;
  state.completed = state.workoutSessions.length;
  state.minutes = Math.round(
    state.workoutSessions.reduce(
      (sum, session) => sum + Number(session.activeSeconds || 0),
      0,
    ) / 60,
  );
  const checkins = preserveCheckinHistory(state.checkins, state.checkinHistoryReview || []);
  state.checkins = checkins.records;
  state.checkinHistoryReview = checkins.review;
  if ("goalWeight" in state && state.goalWeight == null)
    state.goalWeight = null;
  if (state.mealPrefs && typeof state.mealPrefs === "object") {
    state.mealPrefs = { ...state.mealPrefs };
    if ("goalWeight" in state.mealPrefs && state.mealPrefs.goalWeight == null)
      state.mealPrefs.goalWeight = null;
  }
  if (identity.userId) state.profileId = identity.userId;
  if (identity.email) state.accountEmail = identity.email;
  if (identity.userId) state.accountCreated = true;
  return state;
}

export function checkinDay(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

export function dedupeCheckins(input) {
  if (!Array.isArray(input)) return [];
  const byDay = new Map();
  for (const item of input) {
    if (!item || typeof item.date !== "string") continue;
    const day = checkinDay(item.date);
    if (!day || byDay.has(day)) continue;
    byDay.set(day, item);
  }
  return [...byDay.values()];
}

export function hasCheckinForDay(checkins, now = new Date()) {
  const day = checkinDay(now);
  return dedupeCheckins(checkins).some((item) => checkinDay(item.date) === day);
}

export function accountBootstrapView(status) {
  if (status === "loading") return "loading";
  if (status === "error") return "recoverable-error";
  return "ready";
}
