import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateWorkoutFeedback,projectWorkoutFeedback,prepareWorkoutFeedbackSave,validateWorkoutLocks} from '../lib/workout-feedback.mjs';
import {adaptWorkoutPlan,createWorkoutAdaptationPreview,applyWorkoutAdaptation,performanceExerciseId,validateAdaptationRequest} from '../lib/workout-adaptation.mjs';
import {prepareAccountHistorySave,preserveWorkoutFeedback} from '../lib/history-preservation.mjs';
const now=Date.parse('2026-09-17T12:00:00Z');
const exercise={name:'Water rows',sets:1,reps:10,rest:30,target:'Back',equipment:'Water resistance',cue:'Pull with control',modification:'Smaller range',why:'QA test'};
const workout={id:'qa-flow-a',title:'Fake QA workout',duration:5,exercises:[exercise]};
const session=(id,day,reps=10)=>({id,workoutId:workout.id,workoutTitle:workout.title,status:'completed',startedAt:`2026-09-${day}T10:00:00Z`,completedAt:`2026-09-${day}T10:01:00Z`,activeSeconds:20,performances:[{exerciseId:'water-row',exerciseName:'Water rows',reps,setNumber:1,recordedAt:`2026-09-${day}T10:00:30Z`}]});
const history=[session('qa-s1','15'),session('qa-s2','16')];
const feedback=(id,day,rating='Too easy',extra={})=>({id:`qa-feedback-${id}`,sessionId:id,workoutId:workout.id,rating,date:`2026-09-${day}T10:02:00Z`,...extra});
const ratings=[feedback('qa-s1','15'),feedback('qa-s2','16')];
const profile={environments:['Water / pool'],experience:'Beginner',activity:'Sedentary',mobilityLevel:'Full mobility'};
const locks={workouts:[],exercises:{}};
test('feedback must bind actual owned completed session and recorded exercise identity',()=>{
 assert.equal(validateWorkoutFeedback({...ratings[0],exerciseId:'water-row'},history,now).sessionId,'qa-s1');
 for(const extra of [{sessionId:'foreign'},{workoutId:'foreign'},{exerciseId:'foreign'},{exerciseId:''},{rating:'unknown'},{date:'2099-01-01'}]) assert.throws(()=>validateWorkoutFeedback({...ratings[0],...extra},history,now));
 assert.throws(()=>validateWorkoutFeedback(ratings[0],[{...history[0],status:'partial'}],now));
});
test('new feedback retry is idempotent, conflicts fail and legacy raw remains preserved',()=>{
 const state={workoutSessions:history,workoutFeedback:ratings};
 assert.equal(prepareWorkoutFeedbackSave(state,state,now).workoutFeedback.length,2);
 assert.throws(()=>prepareWorkoutFeedbackSave({...state,workoutFeedback:[{...ratings[0],rating:'Too difficult'}]},state,now));
 const legacy={id:'legacy',notes:'QA unknown legacy'};
 const result=preserveWorkoutFeedback([legacy],[],history,now);assert.equal(result.records.length,0);assert.equal(JSON.parse(result.review[0].rawJson).notes,legacy.notes);
});
test('two distinct real sessions are required; repeated same-event ratings cannot manufacture adaptation',()=>{
 const one=adaptWorkoutPlan([workout],[history[0]],[ratings[0],{...ratings[0],id:'different-event'}],{profile,locks,now});assert.equal(one.changes.length,0);
 assert.equal(adaptWorkoutPlan([workout],[],ratings,{profile,locks,now}).changes.length,0);
});
test('easy ratings cannot increase a target not established by actual performance',()=>{
 const result=adaptWorkoutPlan([workout],[history[0],session('qa-s2','16',8)],ratings,{profile,locks,now});assert.equal(result.changes.length,0);assert.match(result.reason,/performance/);
});
test('repeated easy and difficult patterns propose modest valid changes without mutating inputs',()=>{
 const before=JSON.stringify(workout),easy=adaptWorkoutPlan([workout],history,ratings,{profile,locks,now});assert.equal(easy.plan[0].exercises[0].reps,11);
 const difficult=adaptWorkoutPlan([workout],history,ratings.map(r=>({...r,rating:'Too difficult'})),{profile,locks,now});assert.equal(difficult.plan[0].exercises[0].reps,9);
 assert.equal(JSON.stringify(workout),before);assert.equal(easy.plan[0].id,workout.id);assert.equal(easy.plan[0].exercises[0].sets,1);
});
test('the same consumed session pair cannot repeatedly raise or lower targets',()=>{
 const first=adaptWorkoutPlan([workout],history,ratings,{profile,locks,now});
 assert.equal(adaptWorkoutPlan(first.plan,history,ratings,{profile,locks,now}).changes.length,0);
 const reduced=adaptWorkoutPlan([workout],history,ratings.map(r=>({...r,rating:'Too difficult'})),{profile,locks,now});
 assert.equal(adaptWorkoutPlan(reduced.plan,history,ratings.map(r=>({...r,rating:'Too difficult'})),{profile,locks,now}).changes.length,0);
});
test('pain or safety notes block progression even if later ratings are easy',()=>{
 for(const event of [{...ratings[0],rating:'Something hurt'},{...ratings[0],notes:'new weakness'}]) {
 const result=adaptWorkoutPlan([workout],history,[event,...ratings.map(r=>({...r,id:`new-${r.id}`}))],{profile,locks,now});assert.equal(result.changes.length,0);assert.match(result.reason,/review/);
 }
});
test('clinical uncertainty, pregnancy, equipment and mobility do not receive invented clearance',()=>{
 for(const extra of [{health:'QA clinical information'},{movementsToAvoid:'QA limited motion'},{pregnancyStatus:'Pregnant'},{environments:['Bed']},{mobilityLevel:'Bed-based'}])
 assert.equal(adaptWorkoutPlan([workout],history,ratings,{profile:{...profile,...extra},locks,now}).changes.length,0);
});
test('whole-workout and movement keeps preserve locks and unknown exercises remain unchanged',()=>{
 assert.equal(adaptWorkoutPlan([workout],history,ratings,{profile,locks:{workouts:[workout.id],exercises:{}},now}).plan[0],workout);
 assert.equal(adaptWorkoutPlan([workout],history,ratings,{profile,locks:{workouts:[],exercises:{[workout.id]:['water-row']}},now}).changes.length,0);
 const unknown={...exercise,name:'Unknown QA exercise'};
 const result=adaptWorkoutPlan([{...workout,exercises:[exercise,unknown]}],history,ratings,{profile,locks,now});assert.equal(result.plan[0].exercises[1],unknown);
});
test('preview changes exactly one workout only on confirm; stale profile, plan or partial draft rejects',()=>{
 const other={...workout,id:'qa-other'},plan=[workout,other];
 const preview=createWorkoutAdaptationPreview(plan,workout.id,history,ratings,profile,locks,undefined,now);
 assert.equal(plan[0],workout);const changed=applyWorkoutAdaptation(plan,preview,profile,locks);
 assert.equal(changed[1],other);assert.equal(changed[0].id,workout.id);
 assert.throws(()=>applyWorkoutAdaptation([{...workout,title:'edited'},other],preview,profile,locks));
 assert.throws(()=>applyWorkoutAdaptation(plan,preview,{...profile,activity:'Active'},locks));
 assert.throws(()=>applyWorkoutAdaptation(plan,preview,profile,locks,workout.id));
 assert.throws(()=>createWorkoutAdaptationPreview(plan,'foreign',history,ratings,profile,locks,undefined,now));
});
test('uncertain legacy feedback review cannot silently authorize a new progression',()=>{
 const preview=createWorkoutAdaptationPreview([workout],workout.id,history,ratings,profile,locks,undefined,now,[{rawJson:JSON.stringify({...ratings[0],rating:'Something hurt',sessionId:'unknown'})}]);
 assert.equal(preview.changes.length,0);assert.match(preview.reason,/review/);
});
test('per-exercise difficult feedback overrides a later easy whole-workout rating for the same events',()=>{
 const specific=ratings.map(r=>({...r,id:`specific-${r.id}`,exerciseId:'water-row',rating:'Too difficult'}));
 const global=ratings.map(r=>({...r,date:r.date.replace('02','03')}));
 assert.equal(adaptWorkoutPlan([workout],history,[...specific,...global],{profile,locks,now}).plan[0].exercises[0].reps,9);
});
test('shared dose caps and timed target types remain intact',()=>{
 const atCap={...workout,exercises:[{...exercise,reps:20}]},capHistory=history.map(s=>({...s,performances:s.performances.map(p=>({...p,reps:20}))}));
 assert.equal(adaptWorkoutPlan([atCap],capHistory,ratings,{profile,locks,now}).changes.length,0);
 const timed={...workout,exercises:[{...exercise,reps:undefined,seconds:30}]},timedHistory=history.map(s=>({...s,performances:s.performances.map(p=>({...p,reps:0,seconds:30}))}));
 const result=adaptWorkoutPlan([timed],timedHistory,ratings,{profile,locks,now});assert.equal(result.plan[0].exercises[0].seconds,31);assert.equal(result.plan[0].exercises[0].reps,undefined);
});
test('new source identities are deterministic and isolated from legacy unrecorded names, not eligibility grants',()=>{
 const unknown={name:'Fake QA unknown exercise'};assert.equal(performanceExerciseId(unknown),performanceExerciseId(unknown));assert.match(performanceExerciseId(unknown),/^source-v1:/);
 assert.notEqual(performanceExerciseId(unknown),performanceExerciseId({name:'Different QA unknown'}));
 assert.equal(projectWorkoutFeedback(ratings,[],now).valid.length,0);
});
test('feedback and keeps persist through account-owned save while foreign record references reject',()=>{
 const input={plan:[workout],workoutSessions:history,checkins:[],workoutFeedback:ratings,workoutLocks:[workout.id],exerciseLocks:{[workout.id]:['water-row']}};
 const result=prepareAccountHistorySave(input,{workoutSessions:history},now),restored=JSON.parse(JSON.stringify(result));assert.deepEqual(restored.workoutFeedback,ratings);assert.deepEqual(restored.workoutLocks,input.workoutLocks);
 assert.throws(()=>prepareAccountHistorySave({...input,workoutFeedback:[{...ratings[0],sessionId:'other-account'}]},{workoutSessions:history},now));
 assert.throws(()=>validateWorkoutLocks({exerciseLocks:{a:{bad:true}}}));
});
test('adaptation request whitelist rejects client identity, targets, grant flags and malformed fingerprints',()=>{
 assert.equal(validateAdaptationRequest({workoutId:workout.id,action:'preview'}).workoutId,workout.id);
 for(const extra of [{userId:'foreign'},{targets:[100]},{subscriptionAccess:'qa'},{fingerprint:{}},{action:'confirm'},{action:'bad'}]) assert.throws(()=>validateAdaptationRequest({workoutId:workout.id,action:'preview',...extra}));
});
test('premium route uses verified guard, server recompute and exact-owned-JSON CAS; inline controls expose state',async()=>{
 const route=await readFile(new URL('../app/api/workouts/adapt/route.ts',import.meta.url),'utf8'),page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(route,/requirePremium\(request\)/);assert.match(route,/eq\(profiles.authUserId,entitlement.userId\)/);assert.match(route,/eq\(profiles.preferencesJson,original\)/);assert.match(route,/body.fingerprint!==fingerprint/);assert.match(route,/createWorkoutAdaptationPreview\(state.plan/);assert.match(route,/private, no-store/);assert.doesNotMatch(route,/body\.(userId|targets|subscription)/);
 for(const id of ['feedback-session','feedback-exercise','feedback-rating','feedback-notes']) assert.match(page,new RegExp(`htmlFor="${id}"`));assert.match(page,/aria-pressed=\{Boolean\(planLocks/);
});
