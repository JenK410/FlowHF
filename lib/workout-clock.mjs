const nonnegative = value => Number.isFinite(value) && value >= 0 ? value : 0;
const target = value => Number.isFinite(value) && value > 0 ? Math.min(3600,value) : 0;
export function canRestoreWorkoutDraft(draft, workoutId, workout) {
  if(!draft || draft.workoutId!==workoutId) return false;
  const exercise=workout.exercises[draft.exerciseIndex];
  return Number.isInteger(draft.exerciseIndex) && draft.exerciseIndex>=0 && !!exercise &&
    Number.isInteger(draft.setNumber) && draft.setNumber>=1 && draft.setNumber<=exercise.sets &&
    Number.isFinite(draft.activeSeconds) && draft.activeSeconds>=0 &&
    (draft.movementSeconds===undefined || Number.isFinite(draft.movementSeconds) && draft.movementSeconds>=0 && draft.movementSeconds<=draft.activeSeconds) &&
    (draft.originalTargetSeconds===undefined || draft.originalTargetSeconds===(exercise.seconds || 0)) &&
    (draft.selectedTargetSeconds===undefined || !exercise.seconds && draft.selectedTargetSeconds===0 || Number.isFinite(draft.selectedTargetSeconds) && draft.selectedTargetSeconds>0 && draft.selectedTargetSeconds<=3600) &&
    (draft.timeRemaining===undefined || Number.isFinite(draft.timeRemaining) && draft.timeRemaining>=0) && Array.isArray(draft.performances) && draft.performances.every(record=>{
      if(!record || !Number.isInteger(record.exerciseIndex) || record.exerciseIndex<0) return false;
      const recordedExercise=workout.exercises[record.exerciseIndex];
      return !!recordedExercise && (!recordedExercise.name || record.exerciseName===recordedExercise.name) &&
        Number.isInteger(record.setNumber) && record.setNumber>0 && record.setNumber<=recordedExercise.sets &&
        Number.isFinite(record.reps) && record.reps>=0 && (record.seconds===undefined || Number.isFinite(record.seconds) && record.seconds>=0);
    });
}
/** Monotonic clock values are runtime-only; saved drafts store durations, never
 * an absolute monotonic timestamp. Rest and paused time do not count as active.
 */
export function createWorkoutClock(options = {}, now = 0) {
  const originalTargetSeconds=target(options.originalTargetSeconds);
  const selectedTargetSeconds=originalTargetSeconds ? target(options.selectedTargetSeconds) || originalTargetSeconds : 0;
  const activeSeconds=nonnegative(options.activeSeconds);
  const movementSeconds=Math.min(activeSeconds,nonnegative(options.movementSeconds));
  return {phase:options.resting ? 'rest' : 'movement',paused:true,lastTick:now,activeSeconds,movementSeconds,originalTargetSeconds,selectedTargetSeconds,
    restRemaining:nonnegative(options.restRemaining)};
}
export function tickWorkoutClock(clock, now) {
  const timestamp=Math.max(clock.lastTick,Number.isFinite(now) ? now : clock.lastTick);
  const delta=(timestamp-clock.lastTick)/1000;
  const next={...clock,lastTick:timestamp};
  if(clock.paused) return next;
  if(clock.phase==='rest') return {...next,restRemaining:Math.max(0,clock.restRemaining-delta)};
  const actual=clock.selectedTargetSeconds ? Math.min(delta,Math.max(0,clock.selectedTargetSeconds-clock.movementSeconds)) : delta;
  return {...next,activeSeconds:clock.activeSeconds+actual,movementSeconds:clock.movementSeconds+actual};
}
export function pauseWorkoutClock(clock, paused, now) {
  return {...tickWorkoutClock(clock,now),paused};
}
export function changeWorkoutClockPhase(clock, options, now) {
  const current=tickWorkoutClock(clock,now);
  if(options.resting) return {...current,phase:'rest',restRemaining:nonnegative(options.restSeconds),paused:!!options.paused};
  return {...current,phase:'movement',movementSeconds:0,originalTargetSeconds:target(options.targetSeconds),selectedTargetSeconds:target(options.targetSeconds),restRemaining:0,paused:!!options.paused};
}
export function workoutClockRemaining(clock) {
  return clock.phase==='rest' ? clock.restRemaining : clock.selectedTargetSeconds ? Math.max(0,clock.selectedTargetSeconds-clock.movementSeconds) : 0;
}
/** Rest adjusts rest only. Movement changes an explicitly recorded selected
 * target, not active time; reducing below elapsed requires another real second.
 */
export function adjustWorkoutClock(clock, delta, now) {
  const current=tickWorkoutClock(clock,now);
  if(!Number.isFinite(delta)) return current;
  if(current.phase==='rest') return {...current,restRemaining:Math.max(0,Math.min(3600,current.restRemaining+delta))};
  if(!current.originalTargetSeconds) return current;
  const floor=Math.min(current.selectedTargetSeconds,Math.max(1,Math.ceil(current.movementSeconds)+1));
  return {...current,selectedTargetSeconds:Math.min(3600,Math.max(floor,current.selectedTargetSeconds+delta))};
}
export function workoutClockDraft(clock) {
  return {activeSeconds:clock.activeSeconds,movementSeconds:clock.movementSeconds,selectedTargetSeconds:clock.selectedTargetSeconds,
    originalTargetSeconds:clock.originalTargetSeconds,resting:clock.phase==='rest',timeRemaining:workoutClockRemaining(clock)};
}
