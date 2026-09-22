export function workoutRecordKey(workout,index) { return workout.id || `legacy-${index}`; }
export function selectedWorkoutRecord(plan,key) {
  const index=key ? plan.findIndex((workout,index)=>workoutRecordKey(workout,index)===key) : 0;
  if(index<0 || !plan[index]) return null;
  return {...plan[index],id:workoutRecordKey(plan[index],index)};
}
export function replaceWorkoutRecord(plan,key,replacement) {
  if(!plan.some((workout,index)=>workoutRecordKey(workout,index)===key)) throw new RangeError('This workout is no longer in your plan. Reopen your plan before saving.');
  return plan.map((workout,index)=>workoutRecordKey(workout,index)===key ? replacement : workout);
}
