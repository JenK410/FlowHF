import {projectWorkoutHistory} from './workout-history.mjs';
import {projectWorkoutFeedback,validateWorkoutLocks} from './workout-feedback.mjs';
import {SUBSTITUTION_CATALOG,exerciseIdentity} from './workout-substitutions.mjs';
import {isExerciseCompatibleWithMobility} from './workout-mobility.mjs';
import {workoutDose,estimateWorkoutSeconds} from './workout-personalization.mjs';
import {selectedWorkoutRecord,replaceWorkoutRecord} from './workout-records.mjs';

export function performanceExerciseId(exercise) {
  if(typeof exercise.exerciseId==='string' && exercise.exerciseId.trim()) return exercise.exerciseId;
  const catalogId=exerciseIdentity(exercise.name);if(catalogId) return catalogId;
  const bytes=new TextEncoder().encode(String(exercise.name || '').trim().toLowerCase());
  return `source-v1:${btoa(Array.from(bytes,byte=>String.fromCharCode(byte)).join('')).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}`;
}
export function adaptationProfile(state) {
  return {environments:state.environments || [],activity:state.activity,experience:state.experience,
    mobilityLevel:state.mealPrefs?.mobilityLevel || 'Full mobility',pregnancyStatus:state.mealPrefs?.pregnancyStatus,
    movementsToAvoid:state.mealPrefs?.movementsToAvoid || '',health:state.mealPrefs?.health || ''};
}
export function adaptationLocks(state) {
  return validateWorkoutLocks(state);
}
export function validateAdaptationRequest(body) {
  if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).some(key=>!['workoutId','action','fingerprint'].includes(key)) ||
    typeof body.workoutId!=='string' || !body.workoutId.trim() || body.workoutId.length>128 || !['preview','confirm'].includes(body.action) ||
    (body.fingerprint!==undefined && (typeof body.fingerprint!=='string' || !/^[a-f0-9]{64}$/.test(body.fingerprint))) ||
    (body.action==='confirm' && typeof body.fingerprint!=='string')) throw new TypeError('Choose a saved workout and request a fresh preview.');
  return body;
}
function eligible(exercise,profile) {
  const catalog=SUBSTITUTION_CATALOG.find(entry=>entry.id===exerciseIdentity(exercise.name));
  if(!catalog || !Number.isInteger(exercise.sets) || exercise.sets<1 || exercise.sets>30 ||
    !Number.isFinite(exercise.rest) || exercise.rest<0 || exercise.rest>900 ||
    !isExerciseCompatibleWithMobility(catalog.name,profile.mobilityLevel)) return false;
  const env=profile.environments || [];
  return (env.includes(catalog.environment) || (catalog.environment==='Standing only' && env.some(value=>['Home','Gym','Outdoors','Standing only'].includes(value)))) &&
    (['Bodyweight','Wall','Chair','Water resistance'].includes(catalog.gear) || env.includes(catalog.gear));
}
function actualTargetMet(exercise,session) {
  const id=performanceExerciseId(exercise);
  return Array.from({length:exercise.sets},(_,i)=>i+1).every(set=>session.performances.some(p=>p.exerciseId===id && p.setNumber===set && (p.side || '')===(exercise.side || '') &&
    (exercise.seconds ? Number.isFinite(p.seconds) && p.seconds>=exercise.seconds : p.seconds===undefined && p.reps>=exercise.reps)));
}
export function adaptWorkoutPlan(plan,history,feedback,options={}) {
  const now=options.now ?? Date.now(),profile=options.profile || {},locks=options.locks || {workouts:[],exercises:{}};
  const sessions=projectWorkoutHistory(history,now).sessions,ratings=projectWorkoutFeedback(feedback,sessions,now).valid;
  const changes=[];let reason='Two distinct recorded workouts with compatible performance and repeated feedback are needed.';
  if(String(profile.health || '').trim() || String(profile.movementsToAvoid || '').trim() || ['Pregnant','Postpartum','Prefer not to say'].includes(profile.pregnancyStatus))
    return {plan,changes,reason:'You have shared health or movement information that needs individual review. No prescription changes are suggested.'};
  const dose=workoutDose(profile.activity,profile.experience);
  const result=plan.map(workout=>{
    if(locks.workouts.includes(workout.id)){reason='This workout is kept unchanged.';return workout;}
    const relevant=ratings.filter(r=>r.workoutId===workout.id);
    if(relevant.some(r=>r.rating==='Something hurt' || /new weakness|numbness|loss of coordination|severe pain|major injury/i.test(r.notes || ''))) {
      reason='Pain or possible safety information needs review. No progression is suggested. Seek appropriate professional evaluation before treating new weakness, numbness, coordination loss or severe pain as a fitness issue.';return workout;
    }
    const exercises=workout.exercises.map((exercise,index)=>{
      const id=performanceExerciseId(exercise);
      if((locks.exercises[workout.id] || []).includes(id)) {reason='Kept movements remain unchanged.';return exercise;}
      if(!eligible(exercise,profile)) {reason='No reviewed change matches the current movement, equipment, location and mobility constraints.';return exercise;}
      const perSession=new Map();
      for(const rating of relevant.filter(r=>r.exerciseId==null || r.exerciseId===id)) {
        const prior=perSession.get(rating.sessionId);
        if(!prior || rating.exerciseId!=null || prior.exerciseId==null) perSession.set(rating.sessionId,rating);
      }
      const last=[...perSession.values()].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)).slice(-2);
      if(last.length<2) return exercise;
      if(last[0].rating!==last[1].rating) {reason='Recent ratings differ. Keep the current targets until a clearer pattern is recorded.';return exercise;}
      if(!last.every(r=>actualTargetMet(exercise,sessions.find(s=>s.id===r.sessionId)))) {reason='Recorded performance does not establish all current set targets. No automatic prescription change is suggested.';return exercise;}
      if(exercise.adaptation?.sourceSessionIds?.length===2 && last.every(r=>exercise.adaptation.sourceSessionIds.includes(r.sessionId))) {reason='These workout records were already used for a change. Record new workouts and feedback before another adjustment.';return exercise;}
      const direction=last[0].rating==='Too easy' ? 1 : last[0].rating==='Too difficult' ? -1 : 0;
      if(!direction) {reason='Your recent feedback supports keeping this prescription.';return exercise;}
      const timed=Boolean(exercise.seconds),before=timed ? exercise.seconds : exercise.reps;
      const max=timed ? Math.min(180,dose.seconds*2) : Math.min(30,dose.reps*2);
      if(!Number.isInteger(before) || before<(timed ? 5 : 1) || before>max) {reason='These targets are outside the supported automatic adjustment range. Keep them unchanged and review individually.';return exercise;}
      const amount=Math.max(1,Math.floor(before*(direction>0 ? .05 : .1)));
      const after=Math.max(timed ? 5 : 1,Math.min(max,before+direction*amount));
      if(after===before) {reason='The target is already at the supported adjustment boundary.';return exercise;}
      const explanation=`Two distinct completed workouts were rated “${last[0].rating}” and recorded all current set targets.`;
      changes.push({workoutId:workout.id,index,exerciseId:id,name:exercise.name,unit:timed ? 'seconds' : 'reps',before,after,explanation});
      return {...exercise,...(timed ? {seconds:after} : {reps:after}),adaptation:{originalTarget:before,selectedTarget:after,unit:timed ? 'seconds' : 'reps',sourceSessionIds:last.map(r=>r.sessionId)}};
    });
    if(!exercises.some((e,i)=>e!==workout.exercises[i])) return workout;
    return {...workout,exercises,duration:Math.ceil(estimateWorkoutSeconds(exercises)/60)};
  });
  return {plan:result,changes,reason:changes.length ? 'Review these modest, performance-based changes before confirming.' : reason};
}
export function createWorkoutAdaptationPreview(plan,id,history,feedback,profile,locks,partialWorkoutId,now=Date.now(),feedbackReview=[]) {
  const workout=selectedWorkoutRecord(plan,id);if(!workout) throw new RangeError('This saved workout is no longer available.');
  if(partialWorkoutId===id) throw new TypeError('Resume or end the unfinished workout before adapting it.');
  if(feedbackReview.some(entry=>{try{return JSON.parse(entry.rawJson)?.workoutId===id;}catch{return true;}}))
    return {workoutId:id,before:JSON.stringify(workout),context:JSON.stringify({profile,locks}),proposed:workout,changes:[],reason:'Saved feedback for this workout needs review. Uncertain records are preserved and cannot authorize a progression.'};
  const adapted=adaptWorkoutPlan([workout],history,feedback,{profile,locks,now});
  return {workoutId:id,before:JSON.stringify(workout),context:JSON.stringify({profile,locks}),proposed:adapted.plan[0],changes:adapted.changes,reason:adapted.reason};
}
export function applyWorkoutAdaptation(plan,preview,profile,locks,partialWorkoutId) {
  const current=selectedWorkoutRecord(plan,preview.workoutId);
  if(!current || JSON.stringify(current)!==preview.before || JSON.stringify({profile,locks})!==preview.context || partialWorkoutId===preview.workoutId)
    throw new TypeError('This preview is stale or the workout is unfinished. Generate a fresh preview; your plan is unchanged.');
  if(!preview.changes.length) return plan;
  return replaceWorkoutRecord(plan,preview.workoutId,preview.proposed);
}
