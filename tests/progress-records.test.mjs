import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizedMetric,validateMetricRecord,projectMetricHistory,appendMetricRecord,prepareMetricHistorySave,weeklyFlowReview} from '../lib/progress-records.mjs';
import {localWeekStart} from '../lib/user-calendar.mjs';
import {prepareAccountHistorySave} from '../lib/history-preservation.mjs';
import {persistedAccountState} from '../lib/account-state.mjs';
const now=Date.parse('2026-09-17T12:00:00Z');
const entry={id:'qa-weight-1',date:'2026-09-16T12:00:00Z',localDay:'2026-09-16',timeZone:'America/Chicago',kind:'weight',value:100,unit:'kg'};
test('weight and measurement unit conversion preserves original inputs',()=>{
 assert.equal(normalizedMetric(100,'lb','weight').normalizedValue,45.359237);
 assert.equal(normalizedMetric(10,'in','waist').normalizedValue,25.4);
 const result=validateMetricRecord({...entry,value:220.46226218487757,unit:'lb'},now);
 assert.ok(Math.abs(result.normalizedValue-100)<1e-8);assert.equal(result.unit,'lb');
});
test('supported bounds reject zero, negative, infinity, unreasonable values and incompatible units',()=>{
 for(const [value,unit,kind] of [[0,'kg','weight'],[-1,'cm','waist'],[Infinity,'kg','weight'],[1000,'kg','weight'],[401,'cm','waist'],[100,'cm','weight'],[100,'kg','waist']]) assert.throws(()=>normalizedMetric(value,unit,kind));
 for(const value of [20,500]) assert.doesNotThrow(()=>normalizedMetric(value/0.45359237,'lb','weight'));
});
test('timestamps, local days and supplied normalized values must agree',()=>{
 for(const extra of [{date:'2099-01-01'},{localDay:'2026-09-15'},{timeZone:'bad-zone'},{id:''},{normalizedValue:1},{normalizedUnit:'lb'}]) assert.throws(()=>validateMetricRecord({...entry,...extra},now));
});
test('same ID append retry is idempotent; conflicting values are rejected',()=>{
 const records=appendMetricRecord([],entry,now);assert.equal(appendMetricRecord(records,entry,now),records);
 assert.throws(()=>appendMetricRecord(records,{...entry,value:90},now));assert.equal(records[0].value,100);
});
test('metric projections sort actual timestamps, reject future and legacy uncertainty without altering raw records',()=>{
 const records=[{...entry,id:'later',date:'2026-09-17T10:00:00Z',localDay:'2026-09-17'},entry,{date:'2099-01-01',value:50},null];
 const snapshot=JSON.stringify(records),result=projectMetricHistory(records,now);
 assert.equal(result.valid[0].id,entry.id);assert.equal(result.review.length,2);assert.equal(JSON.stringify(records),snapshot);
});
test('new server submissions validate independently while saved unknown legacy and nulls are preserved',()=>{
 const previous={weightHistory:[{date:'2099-01-01',value:100}],measurementHistory:null};
 const result=prepareMetricHistorySave({weightHistory:[entry]},previous,now);
 assert.deepEqual(result.weightHistory[0],previous.weightHistory[0]);assert.equal(result.measurementHistory,null);
 assert.throws(()=>prepareMetricHistorySave({weightHistory:[{...entry,value:-1}]},previous,now));
 assert.throws(()=>prepareMetricHistorySave({measurementHistory:[entry]},previous,now));
});
test('metric duplicate IDs cannot silently replace another submitted record',()=>{
 assert.throws(()=>prepareMetricHistorySave({weightHistory:[entry,{...entry,value:90}]},{},now));
 assert.throws(()=>prepareMetricHistorySave({weightHistory:[{...entry,value:90}]},{weightHistory:[entry]},now));
});
test('optional metrics persist in account serializer without changing manual nutrition or goal values',()=>{
 const previous={goalWeight:null,mealPrefs:{customProtein:111,customCarbs:211,customFat:71},weightHistory:[],checkins:[]};
 const state=persistedAccountState(prepareAccountHistorySave({...previous,weightHistory:[validateMetricRecord(entry,now)]},previous,now),{userId:'qa-a'});
 const restored=JSON.parse(JSON.stringify(state));assert.deepEqual(restored.mealPrefs,previous.mealPrefs);assert.equal(restored.goalWeight,null);assert.equal(restored.weightHistory[0].value,100);
});
test('account input isolation has no shared weight, measurement or weekly-review cache',()=>{
 projectMetricHistory([entry],now);assert.equal(projectMetricHistory([],now).valid.length,0);
 assert.equal(weeklyFlowReview({workoutSessions:[],checkins:[]},now,'America/Chicago').workouts,0);
});
const workout={id:'qa-workout-1',status:'completed',startedAt:'2026-09-15T10:00:00Z',completedAt:'2026-09-15T10:01:00Z',activeSeconds:30,performances:[{exerciseName:'Water rows',reps:8,setNumber:1,recordedAt:'2026-09-15T10:00:30Z'}]};
test('weekly review uses real qualified completion and actual active seconds, not drafts, duplicates or future records',()=>{
 const state={days:3,workoutSessions:[workout,workout,{...workout,id:'draft',status:'partial'},{...workout,id:'future',completedAt:'2099-01-01T00:00:00Z'}],checkins:[]};
 const review=weeklyFlowReview(state,now,'America/Chicago');assert.equal(review.workouts,1);assert.equal(review.activeSeconds,30);assert.equal(review.trainingDays,1);assert.equal(review.weeklyGoal,3);assert.equal(review.happiness,null);
});
test('weekly feelings averages come from actual dated 1–10 check-ins only',()=>{
 const state={checkins:[{date:'2026-09-15T10:00:00Z',score:4,energy:6},{date:'2026-09-16T10:00:00Z',score:8,energy:4},{date:'2099-01-01',score:10,energy:10},{date:'2026-09-16',score:0,energy:4}]};
 const review=weeklyFlowReview(state,now,'America/Chicago');assert.equal(review.checkins,2);assert.equal(review.happiness,6);assert.equal(review.energy,5);
});
test('week boundaries respect Monday, year boundaries, DST and time-zone differences',()=>{
 assert.equal(localWeekStart('2026-01-01T01:00:00Z','America/Chicago'),'2025-12-29');
 assert.equal(localWeekStart('2026-09-14T01:00:00Z','America/Chicago'),'2026-09-07');
 assert.equal(localWeekStart('2026-09-14T01:00:00Z','Asia/Tokyo'),'2026-09-14');
 assert.equal(localWeekStart('2026-03-09T05:30:00Z','America/Chicago'),'2026-03-09');
});
test('no-data weekly review does not invent a goal, trend or happiness score',()=>{
 const review=weeklyFlowReview({},now,'America/Chicago');assert.equal(review.weeklyGoal,null);assert.equal(review.workouts,0);assert.equal(review.happiness,null);assert.equal(review.energy,null);
});
test('new optional forms expose native labels, units, numeric validation, keyboard sliders and readable responsive controls',async()=>{
 const page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8'),css=await readFile(new URL('../app/globals.css',import.meta.url),'utf8');
 for(const name of ['metric-kind','metric-value','metric-unit','checkin-notes']) {assert.match(page,new RegExp(`htmlFor="${name}"`));assert.match(page,new RegExp(`id="${name}"`));}
 assert.match(page,/step="1" value=\{feelings\[key\]\}/);assert.match(page,/aria-invalid=\{Boolean\(fieldError\)\}/);assert.match(page,/role="status"/);
 assert.match(css,/\.progress-record-form[^}]*minmax\(0, 1fr\)/);assert.match(css,/min-height: 48px/);assert.match(css,/\.exercise-substitutions[^}]*grid-column: 2 \/ -1/);
});
