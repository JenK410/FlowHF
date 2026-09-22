import {SUBSTITUTION_CATALOG,exerciseIdentity,substitutionChoices,substituteExercise} from './workout-substitutions.mjs';
import {MOBILITY_LEVELS,isExerciseCompatibleWithMobility} from './workout-mobility.mjs';
import {estimateWorkoutSeconds} from './workout-personalization.mjs';
import {adaptationProfile} from './workout-adaptation.mjs';
import {workoutRecordKey} from './workout-records.mjs';
import {validateRecipe,restrictionProfileFromState} from './recipe-restrictions.mjs';
import {buildGroceryBasket} from './grocery-basket.mjs';
import {recipeApplianceCompatible,fitsMealSlot} from './meal-actions.mjs';
import {projectWorkoutFeedback} from './workout-feedback.mjs';
import {localDayForTimestamp} from './user-calendar.mjs';

export const DAY_SCENARIOS=Object.freeze(['I ate something unplanned','I skipped a meal',"Money’s tight","I couldn’t grocery shop","I’m short on time","I can’t get to the gym","I’m traveling","I’m exhausted","I’m sick/injured","I’m going out tonight","Everything went sideways"]);
const actions=new Set(['shorten','environment','rest','recovery','meal-skipped','meal-changed','pantry','travel','reschedule','simplify']);
const subsystems=new Set(['workout','meal','day']);
const dayDate=day=>typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(`${day}T12:00:00Z`)) && new Date(`${day}T12:00:00Z`).toISOString().slice(0,10)===day;
export function addCivilDays(day,count){if(!dayDate(day) || !Number.isInteger(count)) throw new TypeError('Choose a valid day.');const date=new Date(`${day}T12:00:00Z`);date.setUTCDate(date.getUTCDate()+count);return date.toISOString().slice(0,10);}
const weekNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export function baseWorkoutForDay(plan,day){
 if(!dayDate(day)) throw new TypeError('Choose a valid day.');
 const name=weekNames[new Date(`${day}T12:00:00Z`).getUTCDay()];
 const explicit=(plan || []).filter(w=>weekNames.some(n=>String(w.day || '').toLowerCase().startsWith(n.slice(0,3).toLowerCase())));
 return explicit.length ? explicit.find(w=>String(w.day).toLowerCase().startsWith(name.slice(0,3).toLowerCase())) || null : plan?.[0] || null;
}
const recordFor=(state,id)=>{const plan=state.plan || [],index=plan.findIndex((w,i)=>workoutRecordKey(w,i)===id);return index<0 ? null : {...plan[index],id:workoutRecordKey(plan[index],index)};};
export function validateDayEvent(event,state,now=Date.now()){
 if(!event || typeof event!=='object' || Array.isArray(event) || typeof event.id!=='string' || !event.id.trim() || event.id.length>128 ||
  event.ownerId!==state.profileId || !DAY_SCENARIOS.includes(event.type) || !actions.has(event.action) || !subsystems.has(event.subsystem) ||
 event.mode!=='temporary' || typeof event.timestamp!=='string' || !Number.isFinite(Date.parse(event.timestamp)) || Date.parse(event.timestamp)>now ||
  !dayDate(event.from) || !dayDate(event.through) || event.from>event.through || event.through>addCivilDays(event.from,60) ||
  typeof event.resolved!=='boolean' || event.note!==undefined && (typeof event.note!=='string' || event.note.length>2000)) throw new TypeError('This temporary adjustment needs valid dates, identity and options.');
 if(typeof event.timeZone!=='string' || localDayForTimestamp(event.timestamp,event.timeZone)!==event.from) throw new TypeError('The adjustment day must match its actual timestamp and time zone.');
 if(event.originalRef!==null && (typeof event.originalRef!=='string' || !recordFor(state,event.originalRef))) throw new TypeError('Choose a workout from this account’s saved plan.');
 if(event.adaptedRef!==`day:${event.id}`) throw new TypeError('This adjustment reference is invalid.');
 if(event.minutes!==undefined && (!Number.isInteger(event.minutes) || event.minutes<5 || event.minutes>180)) throw new TypeError('Choose 5–180 whole minutes.');
 if(event.mealSlot!==undefined && (!Number.isInteger(event.mealSlot) || event.mealSlot<0 || event.mealSlot>5)) throw new TypeError('Choose a valid meal period.');
 if(['meal-skipped','meal-changed','pantry'].includes(event.action) && event.mealSlot===undefined) throw new TypeError('Choose which meal changed.');
 if(event.mealName!==undefined && (typeof event.mealName!=='string' || !event.mealName.trim() || event.mealName.length>120)) throw new TypeError('Enter a short meal name.');
 if(event.environments!==undefined && (!Array.isArray(event.environments) || event.environments.length>24 || event.environments.some(e=>typeof e!=='string' || !e.trim() || e.length>80))) throw new TypeError('Choose your actual temporary setup.');
 if(event.action==='reschedule' && (!dayDate(event.targetDay) || event.targetDay<=event.from || event.targetDay>addCivilDays(event.from,14))) throw new TypeError('Choose a later day within the next two weeks.');
 if(event.action!=='travel' && event.from!==event.through) throw new TypeError('This adjustment applies only to the selected day.');
 if(['shorten','environment','recovery','travel','reschedule'].includes(event.action) && !event.originalRef) throw new TypeError('Choose the actual saved workout.');
 if(event.action==='shorten' && !event.minutes) throw new TypeError('Choose the available workout time.');
 if(event.type==='I’m sick/injured' && event.action!=='rest') throw new TypeError('Pause training and follow clinician guidance; unknown illness or injury does not permit invented movements.');
 if(['environment','travel'].includes(event.action) && !event.environments?.length) throw new TypeError('Choose the actual temporary environment and equipment.');
 if(event.resolvedAt!==undefined && (!Number.isFinite(Date.parse(event.resolvedAt)) || Date.parse(event.resolvedAt)>now || Date.parse(event.resolvedAt)<Date.parse(event.timestamp))) throw new TypeError('This adjustment resolution time is invalid.');
 const allowed=new Set(['id','ownerId','type','action','subsystem','timestamp','timeZone','from','through','mode','originalRef','adaptedRef','resolved','resolvedAt','note','minutes','mealSlot','mealName','environments','targetDay','recipeId']);
 if(Object.keys(event).some(key=>!allowed.has(key))) throw new TypeError('Unsupported adjustment fields; no prescription or nutrition payload is accepted.');
 if(event.recipeId!==undefined && (typeof event.recipeId!=='string' || !event.recipeId.trim() || event.recipeId.length>256)) throw new TypeError('Choose a saved recipe.');
 return event;
}
export function prepareDayEventSave(input,previous={},now=Date.now()){
 if(previous.dayAdaptations!=null && !Array.isArray(previous.dayAdaptations)) {
  if(JSON.stringify(input.dayAdaptations)===JSON.stringify(previous.dayAdaptations)) return input;
  throw new TypeError('Existing adjustment history needs review before changes can be saved.');
 }
 if(input.dayAdaptations!=null && !Array.isArray(input.dayAdaptations)) throw new TypeError('Adjustments must be a list.');
 const prior=Array.isArray(previous.dayAdaptations) ? previous.dayAdaptations : [], incoming=input.dayAdaptations || [],map=new Map(prior.filter(e=>e && typeof e.id==='string').map(e=>[e.id,e])),legacy=prior.filter(e=>!e || typeof e.id!=='string'),snapshots=new Set(prior.map(e=>JSON.stringify(e)));
 if(incoming.length>10000) throw new RangeError('Adjustment history exceeds supported limits.');
 for(const event of incoming){
  if(snapshots.has(JSON.stringify(event))) continue;
  const old=map.get(event?.id);if(old && JSON.stringify(old)===JSON.stringify(event)) continue;
  validateDayEvent(event,input,now);
  if(!old && input.partialWorkout && event.subsystem!=='meal' && !['rest','simplify'].includes(event.action))
    throw new TypeError('Resume or end the unfinished workout before changing its prescription.');
  if(old && input.partialWorkout?.workoutSnapshot?.dayAdaptationId===event.id)
    throw new TypeError('Resume or end the unfinished temporary workout before resolving its adjustment.');
  if(old){const {resolved,resolvedAt,...before}=old,{resolved:nextResolved,resolvedAt:nextAt,...after}=event;
   if(JSON.stringify(before)!==JSON.stringify(after) || resolved || !nextResolved || !nextAt) throw new TypeError('Adjustment identities are immutable; resolve an adjustment or create a new one.');}
  map.set(event.id,event);
 }
 return {...input,dayAdaptations:[...legacy,...map.values()]};
}
export function appendDayEvent(state,event,now=Date.now()){
 if(state.dayAdaptations!=null && !Array.isArray(state.dayAdaptations)) throw new TypeError('Existing adjustment history needs review.');
 validateDayEvent(event,state,now);return prepareDayEventSave({...state,dayAdaptations:[...(state.dayAdaptations || []),event]},state,now);
}
export function resolveDayEvent(state,id,now=Date.now()){
 const events=Array.isArray(state.dayAdaptations) ? state.dayAdaptations : [],event=events.find(e=>e?.id===id);if(!event || event.resolved) return state;
 if(state.partialWorkout?.workoutSnapshot?.dayAdaptationId===id) throw new Error('Resume or end this unfinished temporary workout before returning to normal.');
 return prepareDayEventSave({...state,dayAdaptations:events.map(e=>e?.id===id ? {...e,resolved:true,resolvedAt:new Date(now).toISOString()} : e)},state,now);
}
export function activeDayEvents(state,day){
 const valid=(Array.isArray(state.dayAdaptations) ? state.dayAdaptations : []).filter(event=>{try{validateDayEvent(event,state);return !event.resolved && (event.from<=day && event.through>=day || event.action==='reschedule' && event.targetDay===day);}catch{return false;}});
 return valid.sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp) || a.id.localeCompare(b.id));
}
const safeExercise=(exercise,profile)=>{
 const known=SUBSTITUTION_CATALOG.find(e=>e.id===exerciseIdentity(exercise.name));
 const environments=profile.environments || [];
 return !!known && Number.isInteger(exercise.sets) && exercise.sets>0 && exercise.sets<=30 &&
  Number.isFinite(exercise.rest) && exercise.rest>=0 && exercise.rest<=900 &&
  (exercise.seconds ? Number.isInteger(exercise.seconds) && exercise.seconds>=5 && exercise.seconds<=1800 : Number.isInteger(exercise.reps) && exercise.reps>0 && exercise.reps<=1000) &&
  isExerciseCompatibleWithMobility(known.name,profile.mobilityLevel) &&
  (environments.includes(known.environment) || known.environment==='Standing only' && environments.some(e=>['Home','Gym','Outdoors','Standing only'].includes(e))) &&
  (['Bodyweight','Wall','Chair','Water resistance'].includes(known.gear) || environments.includes(known.gear));
};
export function temporaryWorkout(workout,profile,event){
 if(!workout) return {workout:null,notice:'No workout is scheduled for this day.'};
 if(event.action==='rest' || event.action==='simplify') return {workout:null,notice:'Recovery/rest today. Your saved program is unchanged; no extra workout is added tomorrow.'};
 if(String(profile.health || '').trim() || String(profile.movementsToAvoid || '').trim() || /new weakness|numbness|loss of coordination|severe pain|major injury/i.test(event.note || '') || ['Pregnant','Postpartum','Prefer not to say'].includes(profile.pregnancyStatus) || !MOBILITY_LEVELS.includes(profile.mobilityLevel))
  return {workout:null,notice:'Your health or movement information requires individual review. Choose rest or clinician-approved movement; Flow will not invent a medical adaptation.'};
 const setup={...profile,environments:event.environments || profile.environments},exercises=[];
 for(let i=0;i<workout.exercises.length;i++){
  const exercise=workout.exercises[i];let replacement=exercise;
  if(!safeExercise(exercise,setup)){
   const choice=substitutionChoices(exercise,setup).choices[0];
   if(!choice) return {workout:null,notice:'No reviewed, equipment- and mobility-compatible equivalent is available for every movement. Choose rest or review your actual setup; no unsafe fallback was added.'};
   replacement=substituteExercise(workout,i,choice.id,setup).exercises[i];
  }
  if(!safeExercise(replacement,setup)) return {workout:null,notice:'This movement needs individual review.'};
  exercises.push({...replacement});
 }
 let reduced=exercises;
 const budget=event.minutes ? event.minutes*60 : event.action==='recovery' ? Math.max(300,Math.floor(estimateWorkoutSeconds(exercises)/2)) : Infinity;
 // Reduce sets across all focus movements first, never add a new movement.
 while(estimateWorkoutSeconds(reduced)>budget && reduced.some(e=>e.sets>1)) reduced=reduced.map(e=>({...e,sets:Math.max(1,e.sets-1)}));
 while(estimateWorkoutSeconds(reduced)>budget && reduced.some(e=>e.reps>1 || e.seconds>5)) reduced=reduced.map(e=>({...e,...(e.seconds ? {seconds:Math.max(5,Math.floor(e.seconds*.8))} : {reps:Math.max(1,Math.floor(e.reps*.8))})}));
 if(estimateWorkoutSeconds(reduced)>budget) return {workout:null,notice:'The reviewed workout does not fit this time window without losing its focus. Choose rest or a longer window.'};
 return {workout:{...workout,id:`temporary:${event.id}`,baseWorkoutId:workout.id,dayAdaptationId:event.id,title:`${workout.title} · temporary`,exercises:reduced,duration:Math.ceil(estimateWorkoutSeconds(reduced)/60)},notice:'Temporary only. Original focus and saved program preserved.'};
}
export function workoutOverlay(state,day,base){
 const active=activeDayEvents(state,day).filter(e=>e.subsystem!=='meal');
 if(active.some(e=>e.type==='I’m sick/injured' && e.action==='rest')) return {workout:null,event:active.find(e=>e.type==='I’m sick/injured'),notice:'Training paused. Follow individualized clinician guidance; no medical movement adaptation was invented.'};
 let workout=base,notice='',event=null;
 const ratings=projectWorkoutFeedback(state.workoutFeedback,state.workoutSessions || []).valid;
 let environments=adaptationProfile(state).environments,minutes;
 for(const next of active){
  if(next.action==='reschedule'){
   if(next.targetDay===day){const original=recordFor(state,next.originalRef);
    if(workout && workoutRecordKey(workout,0)!==next.originalRef) {notice='A workout is already scheduled; the moved workout was not stacked.';continue;}
    workout=original;event=next;notice='Moved to this day only; no duplicate workout added.';
   }else if(workout && (workout.id===next.originalRef || workout.baseWorkoutId===next.originalRef)){workout=null;event=next;notice='Moved to a later day. Your base schedule is preserved.';}continue;
  }
  if(next.action!=='travel' && next.originalRef && workout && next.originalRef!==(workout.baseWorkoutId || workout.id)) continue;
  if(next.environments) environments=next.environments;
  if(next.minutes) minutes=minutes ? Math.min(minutes,next.minutes) : next.minutes;
  const original=next.action==='travel' ? recordFor(state,workout?.baseWorkoutId || workout?.id) || workout : next.originalRef ? recordFor(state,next.originalRef) : workout;
  if(!['rest','simplify'].includes(next.action) && ratings.some(r=>r.workoutId===original?.id && r.rating==='Something hurt')) {workout=null;notice='Recorded pain needs review; choose rest or individualized clinician guidance. No movement adaptation was invented.';event=next;continue;}
  const result=temporaryWorkout(original,{...adaptationProfile(state),environments},{...next,...(minutes ? {minutes} : {})});workout=result.workout;notice=result.notice;event=next;
 }
 return {workout,notice,event};
}
export function selectedDayWorkout(state,day,base){
 const view=workoutOverlay(state,day,base),partial=state.partialWorkout,snapshot=partial?.workoutSnapshot;
 if(view.event && !view.workout) return view;
 if(snapshot && (snapshot.baseWorkoutId || snapshot.id)===base?.id){
  const valid=snapshot.id===partial.workoutId && typeof snapshot.title==='string' && snapshot.title.trim() && typeof snapshot.focus==='string' &&
   Number.isFinite(snapshot.duration) && snapshot.duration>0 && Array.isArray(snapshot.exercises) && snapshot.exercises.length>0 && snapshot.exercises.length<=100 &&
   snapshot.exercises.every(e=>typeof e.name==='string' && e.name.trim() && Number.isInteger(e.sets) && e.sets>0 && e.sets<=30 && Number.isFinite(e.rest) && e.rest>=0 && e.rest<=900 &&
    (e.seconds ? Number.isInteger(e.seconds) && e.seconds>0 && e.seconds<=1800 : Number.isInteger(e.reps) && e.reps>0 && e.reps<=1000)) &&
   (!snapshot.dayAdaptationId || (Array.isArray(state.dayAdaptations) ? state.dayAdaptations : []).some(event=>{try{validateDayEvent(event,state);return event.id===snapshot.dayAdaptationId && event.originalRef===snapshot.baseWorkoutId;}catch{return false;}}));
  return valid ? {...view,workout:snapshot,notice:'Resume the captured unfinished prescription; your current base plan remains unchanged.'} : {workout:null,event:view.event,notice:'This unfinished workout snapshot needs review. It has been preserved; no new workout or completion was created.'};
 }
 return view;
}
export function confirmedPantryRecipe(state,recipe,slot){
 const prefs=state.mealPrefs || {},profile=restrictionProfileFromState(state),pantry=String(prefs.pantry || '').split(/,|\n/).map(s=>s.trim()).filter(Boolean);
 if(!validateRecipe(recipe,profile).allowed || !fitsMealSlot(recipe,slot,prefs.breakfastPreference) || !recipeApplianceCompatible(recipe,prefs.appliances || [])) return false;
 const servings=(Number(prefs.householdAdults)||1)+(Number(prefs.householdChildren)||0);
 const basket=buildGroceryBasket([{recipe,selectedServings:servings}],pantry,profile);
 return basket.items.length>0 && basket.items.every(item=>item.state==='owned' && item.requiredQuantity!==null);
}
export function mealOverlay(state,day,slot){
 const events=activeDayEvents(state,day).filter(e=>e.subsystem!=='workout' && e.mealSlot===slot),event=events.at(-1);
 if(!event) return null;
 if(event.action==='pantry'){
  const recipes=[...(Array.isArray(state.userRecipes) ? state.userRecipes : []),...(Array.isArray(state.mealPrefs?.addedRecipes) ? state.mealPrefs.addedRecipes : [])],matches=recipes.filter(r=>r.id===event.recipeId),recipe=matches.length && matches.every(r=>JSON.stringify(r)===JSON.stringify(matches[0])) ? matches[0] : null;
  const selectedBySlot=new Map();for(const active of activeDayEvents(state,day).filter(e=>e.mealSlot!==undefined)) selectedBySlot.set(active.mealSlot,active);
  const selected=[...selectedBySlot].filter(([,e])=>e.action==='pantry').map(([mealSlot,e])=>{const candidates=recipes.filter(r=>r.id===e.recipeId);return {slot:mealSlot,recipe:candidates.length && candidates.every(r=>JSON.stringify(r)===JSON.stringify(candidates[0])) ? candidates[0] : null};});
  const prefs=state.mealPrefs || {},servings=(Number(prefs.householdAdults)||1)+(Number(prefs.householdChildren)||0),pantry=String(prefs.pantry || '').split(/,|\n/).map(s=>s.trim()).filter(Boolean);
  const compatible=selected.every(item=>item.recipe && confirmedPantryRecipe(state,item.recipe,item.slot));
  const basket=compatible ? buildGroceryBasket(selected.map(item=>({recipe:item.recipe,selectedServings:servings})),pantry,restrictionProfileFromState(state)) : null;
  const enough=basket?.items.length && basket.items.every(item=>item.state==='owned' && item.requiredQuantity!==null);
  return recipe && compatible && enough ? {event,status:'pantry',recipe,notice:'Known quantities cover the selected temporary pantry meals together; pantry has not been depleted automatically.'} : {event,status:'unknown',notice:'Not enough confirmed compatible pantry quantities or recipe yield for the selected temporary meals. No food or macros were invented.'};
 }
 return {event,status:event.action==='meal-skipped' ? 'skipped' : 'changed',name:event.mealName || null,nutrition:null,notice:'This meal period changed. Nutrition is unknown; no forced redistribution or next-day restriction was applied.'};
}
export function repeatedDaySuggestion(state){
 const events=(Array.isArray(state.dayAdaptations) ? state.dayAdaptations : []).filter(e=>e?.action==='shorten' && e.minutes && (()=>{try{validateDayEvent(e,state);return e.from<=localDayForTimestamp(Date.now(),e.timeZone);}catch{return false;}})());
 const groups=new Map();for(const e of events){const weekday=weekNames[new Date(`${e.from}T12:00:00Z`).getUTCDay()],key=`${weekday}:${e.minutes}`,group=groups.get(key)||new Set();group.add(e.from);groups.set(key,group);}
 const match=[...groups].find(([,days])=>days.size>=3);if(!match) return null;
 const [weekday,minutes]=match[0].split(':');return `${weekday}s are often short on time. Want to review your preferences for a ${minutes}-minute day? No changes have been applied.`;
}
