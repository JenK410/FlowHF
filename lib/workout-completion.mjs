export function setTargetMet(exercise,reps,seconds) {
  if(exercise.reps) return Number.isInteger(exercise.reps) && exercise.reps>0 && exercise.reps<=1000 && Number.isInteger(reps) && reps>=exercise.reps;
  if(exercise.seconds) return Number.isFinite(exercise.seconds) && exercise.seconds>0 && exercise.seconds<=3600 && Number.isFinite(seconds) && seconds>=exercise.seconds;
  return false;
}
/** @template {{id:string,status:string,activeSeconds:number}} T
 * @param {T[]} sessions @param {T} session */
export function appendCompletedSession(sessions,session) {
  if(session.status!=='completed' || !session.id.trim() || !Number.isFinite(session.activeSeconds) || session.activeSeconds<=0 || sessions.some(item=>item.id===session.id)) return sessions;
  return [...sessions,session];
}
export function workoutTargetsMet(workout,performances) {
  return workout.exercises.length>0 && workout.exercises.every((exercise,index)=> Number.isInteger(exercise.sets) && exercise.sets>0 && exercise.sets<=30 &&
    Array.from({length:exercise.sets},(_,set)=>set+1).every(set=>performances.some(record=>
      record.exerciseIndex===index && record.setNumber===set && (!exercise.name || record.exerciseName===exercise.name) && setTargetMet(
        exercise.seconds && record.originalTargetSeconds===exercise.seconds && Number.isFinite(record.selectedTargetSeconds) && record.selectedTargetSeconds>0 && record.selectedTargetSeconds<=3600
          ? {...exercise,seconds:record.selectedTargetSeconds} : exercise,
        record.reps,record.seconds || 0)
    )));
}
