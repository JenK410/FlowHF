// A read-only projection: never migrate or erase questionable historical records.
export function projectWorkoutHistory(records = [], now = Date.now()) {
  const sessions = [], review = [], seen = new Set();
  for (const record of Array.isArray(records) ? records : []) {
    const start = Date.parse(record?.startedAt), end = Date.parse(record?.completedAt);
    if (typeof record?.id !== 'string' || !record.id.trim() || record.id.length > 128 ||
        typeof record.startedAt !== 'string' || typeof record.completedAt !== 'string' ||
        !record.startedAt.includes('T') || !record.completedAt.includes('T') ||
        (record.workoutTitle !== undefined && typeof record.workoutTitle !== 'string') ||
        (record.workoutId !== undefined && typeof record.workoutId !== 'string') ||
        record.status !== 'completed' || !Number.isFinite(start) ||
        !Number.isFinite(end) || end < start || end > now ||
        !Number.isFinite(record.activeSeconds) || record.activeSeconds <= 0 ||
        record.activeSeconds > (end - start) / 1000 + 1 || !Array.isArray(record.performances) ||
        !record.performances.length || record.performances.some(p => !p || typeof p.exerciseName !== 'string' ||
          !p.exerciseName.trim() || !Number.isInteger(p.setNumber) || p.setNumber < 1 || p.setNumber > 30 ||
          !Number.isInteger(p.reps) || p.reps < 0 || p.reps > 1000 ||
          (p.side !== undefined && typeof p.side !== 'string') ||
          (p.exerciseId != null && typeof p.exerciseId !== 'string') ||
          typeof p.recordedAt !== 'string' || !Number.isFinite(Date.parse(p.recordedAt)) ||
          Date.parse(p.recordedAt) < start || Date.parse(p.recordedAt) > end ||
          (p.seconds !== undefined && (!Number.isFinite(p.seconds) || p.seconds < 0 || p.seconds > 3600)))) {
      review.push(record); continue;
    }
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    sessions.push(record);
  }
  sessions.sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  const series = new Map();
  for (const session of sessions) {
    const best = new Map();
    for (const performance of session.performances) {
      const at = Date.parse(performance?.recordedAt);
      if (!performance?.exerciseName?.trim() || !Number.isInteger(performance.reps) ||
          performance.reps <= 0 || performance.reps > 1000 ||
          !Number.isInteger(performance.setNumber) || performance.setNumber <= 0 ||
          !Number.isFinite(at) || at < Date.parse(session.startedAt) || at > Date.parse(session.completedAt)) continue;
      if (!performance.exerciseId) continue; // Legacy names do not prove stable exercise identity.
      const key = `${performance.exerciseId}|${performance.side || 'both'}|${performance.seconds !== undefined ? 'timed' : 'reps'}`;
      const prior = best.get(key);
      if (!prior || performance.reps > prior.reps) best.set(key, performance);
    }
    for (const [key, performance] of best) {
      series.set(key, [...(series.get(key) || []), {sessionId: session.id, ...performance}]);
    }
  }
  const improvements = [...series.entries()].filter(([, points]) => points.length >= 2)
    .map(([key, points]) => ({key, name: points.at(-1).exerciseName, side: points.at(-1).side,
      first: points[0].reps, last: points.at(-1).reps, sessionCount: points.length}));
  return {sessions, review, improvements, activeSeconds: sessions.reduce((sum, s) => sum + s.activeSeconds, 0)};
}
