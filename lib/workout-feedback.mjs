import {projectWorkoutHistory} from './workout-history.mjs';
export const WORKOUT_RATINGS=['Too easy','Just right','Challenging but good','Too difficult','Something hurt'];
export const WORKOUT_FRICTION=['Nothing got in the way','Time','Energy','Pain or discomfort','Equipment or space','Instructions were unclear','Workout felt too hard','Another reason'];
export function validateWorkoutLocks(state) {
  const identifiers=values=>Array.isArray(values) && values.length<=1000 && values.every(id=>typeof id==='string' && id.trim() && id.length<=256);
  if(state.workoutLocks!=null && !identifiers(state.workoutLocks)) throw new TypeError('Saved workout locks need review.');
  if(state.exerciseLocks!=null && (typeof state.exerciseLocks!=='object' || Array.isArray(state.exerciseLocks) || Object.keys(state.exerciseLocks).length>1000 || Object.entries(state.exerciseLocks).some(([id,ids])=>!id.trim() || id.length>128 || !identifiers(ids)))) throw new TypeError('Saved movement locks need review.');
  return {workouts:state.workoutLocks || [],exercises:state.exerciseLocks || {}};
}
export function validateWorkoutFeedback(record,sessions,now=Date.now()) {
  const session=projectWorkoutHistory(sessions,now).sessions.find(s=>s.id===record?.sessionId);
  if(!session || typeof session.workoutId!=='string' || !session.workoutId || record.workoutId!==session.workoutId)
    throw new TypeError('Feedback must refer to your own recorded completed workout.');
  if(typeof record.id!=='string' || !record.id.trim() || record.id.length>128 || !WORKOUT_RATINGS.includes(record.rating) ||
    typeof record.date!=='string' || !Number.isFinite(Date.parse(record.date)) || Date.parse(record.date)>now || Date.parse(record.date)<Date.parse(session.completedAt))
    throw new TypeError('Choose a valid rating for this recorded workout.');
  if(record.exerciseId!=null && (typeof record.exerciseId!=='string' || !record.exerciseId.trim() || record.exerciseId.length>256 || !session.performances.some(p=>p.exerciseId===record.exerciseId)))
    throw new TypeError('This exercise identity is not in the selected recorded workout.');
  if(record.notes!==undefined && (typeof record.notes!=='string' || record.notes.length>2000)) throw new TypeError('Feedback notes must be text of at most 2000 characters.');
  if(record.friction!==undefined && !WORKOUT_FRICTION.includes(record.friction)) throw new TypeError('Choose a valid workout friction answer.');
  return record;
}
export function projectWorkoutFeedback(records,sessions,now=Date.now()) {
  const valid=[],review=[],seen=new Map();
  for(const record of Array.isArray(records) ? records : records==null ? [] : [records]) {
    try {
      validateWorkoutFeedback(record,sessions,now);
      if(seen.has(record.id)){if(seen.get(record.id)!==JSON.stringify(record)) review.push(record);continue;}
      seen.set(record.id,JSON.stringify(record));valid.push(record);
    } catch {review.push(record);}
  }
  valid.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  return {valid,review};
}
export function prepareWorkoutFeedbackSave(input,previous={},now=Date.now()) {
  for(const key of ['workoutLocks','exerciseLocks']) if(JSON.stringify(input[key])!==JSON.stringify(previous[key])) validateWorkoutLocks({[key]:input[key]});
  if(input.workoutFeedback!=null && !Array.isArray(input.workoutFeedback)) throw new TypeError('Workout feedback must be a list.');
  const prior=Array.isArray(previous.workoutFeedback) ? previous.workoutFeedback : previous.workoutFeedback==null ? [] : [previous.workoutFeedback];
  const incoming=input.workoutFeedback || [],known=new Set(prior.map(record=>JSON.stringify(record))),identities=new Map(prior.filter(Boolean).map(record=>[record.id,JSON.stringify(record)]));
  for(const record of incoming) {
    const json=JSON.stringify(record);if(known.has(json)) continue;
    validateWorkoutFeedback(record,input.workoutSessions || [],now);
    if(identities.has(record.id) && identities.get(record.id)!==json) throw new TypeError('This feedback identity already belongs to another record.');
    identities.set(record.id,json);
  }
  return {...input,
    ...(input.workoutLocks===undefined && previous.workoutLocks!==undefined ? {workoutLocks:previous.workoutLocks} : {}),
    ...(input.exerciseLocks===undefined && previous.exerciseLocks!==undefined ? {exerciseLocks:previous.exerciseLocks} : {}),
    workoutFeedback:[...new Map([...prior,...incoming].map(record=>[JSON.stringify(record),record])).values()]};
}
