import test from 'node:test';
import assert from 'node:assert/strict';
import {persistedAccountState} from '../lib/account-state.mjs';
import {preserveWorkoutHistory,assertSafeAccountJson,MAX_ACCOUNT_BYTES,prepareAccountHistorySave,localDayForTimestamp,validateNewCheckin} from '../lib/history-preservation.mjs';
const session={id:'a',status:'completed',startedAt:'2026-09-15T10:00:00Z',completedAt:'2026-09-15T10:01:00Z',activeSeconds:30,notes:'QA original notes',performances:[{exerciseName:'Water rows',reps:8,setNumber:1,recordedAt:'2026-09-15T10:00:30Z',side:'left',originalTargetSeconds:undefined}]};
test('mixed history survives unrelated preference save and JSON refresh without invented credit',()=>{
 const invalid=[{...session,id:'legacy',activeSeconds:undefined},{...session,id:'future',completedAt:'2099-01-01T00:00:00Z'},{...session,id:'partial',status:'partial'},null];
 const first=persistedAccountState({workoutSessions:[session,...invalid],goal:'maintain'});
 assert.equal(first.completed,1);assert.equal(first.minutes,1);assert.equal(first.workoutHistoryReview.length,4);
 const next=persistedAccountState({...JSON.parse(JSON.stringify(first)),goal:'strength'});
 assert.deepEqual(next.workoutHistoryReview,first.workoutHistoryReview);
 assert.equal(next.workoutSessions[0].notes,'QA original notes');assert.equal(next.workoutSessions[0].performances[0].side,'left');
});
test('conflicting duplicate IDs preserve alternate raw record without extra stats; exact duplicates are idempotent',()=>{
 const different={...session,notes:'alternate'};
 const first=preserveWorkoutHistory([session,session,different]);
 assert.equal(first.records.length,1);assert.equal(first.review.length,1);assert.equal(JSON.parse(first.review[0].rawJson).notes,'alternate');
 assert.deepEqual(preserveWorkoutHistory(first.records,first.review),first);
});
test('malformed checkins remain review while distinct valid same-day records are preserved',()=>{
 const a={date:'2026-09-15T10:00:00Z',score:4,energy:5},b={...a,date:'2026-09-15T11:00:00Z',score:6};
 const state=persistedAccountState({checkins:[a,b,{...a,score:-1}]});
 assert.equal(state.checkins.length,2);assert.equal(state.checkinHistoryReview.length,1);
 assert.deepEqual(persistedAccountState(JSON.parse(JSON.stringify(state))).checkinHistoryReview,state.checkinHistoryReview);
});
test('account inputs have no shared quarantine cache and identity is verified separately',()=>{
 const a=persistedAccountState({workoutSessions:[{...session,activeSeconds:undefined}]},{userId:'qa-a'});
 const b=persistedAccountState({workoutSessions:[]},{userId:'qa-b'});
 assert.equal(a.workoutHistoryReview.length,1);assert.equal(b.workoutHistoryReview.length,0);assert.equal(b.profileId,'qa-b');
});
test('malicious JSON keys or auth fields cannot become preserved executable state',()=>{
 for(const raw of [JSON.parse('{"__proto__":{"admin":true}}'),{...session,admin:true},{...session,performances:[{constructor:'bad'}]}])
 assert.throws(()=>preserveWorkoutHistory([raw]));
 const bad={source:'workoutSessions',reason:'review',rawJson:'{"qaBypass":true}'};
 assert.throws(()=>preserveWorkoutHistory([], [bad]));assert.equal({}.admin,undefined);
});
test('oversize or malformed review rejects atomically; original input remains intact',()=>{
 const source={...session,notes:'x'.repeat(129*1024)};const before=JSON.stringify(source);
 assert.throws(()=>preserveWorkoutHistory([source]),RangeError);assert.equal(JSON.stringify(source),before);
 assert.throws(()=>preserveWorkoutHistory([],[{source:'wrong',rawJson:'{}',reason:'review'}]));
 assert.throws(()=>assertSafeAccountJson({text:'x'.repeat(MAX_ACCOUNT_BYTES)}),RangeError);
});
test('valid history is unchanged and optional undefined properties serialize safely',()=>{
 const result=preserveWorkoutHistory([session]);assert.equal(result.records[0],session);
 assert.equal(result.review.length,0);assert.doesNotThrow(()=>assertSafeAccountJson({optional:undefined}));
});
const now=Date.parse('2026-09-17T12:00:00Z');
const checkin={id:'qa-checkin-1',date:'2026-09-17T01:00:00Z',localDay:'2026-09-16',timeZone:'America/Chicago',score:5,energy:6,notes:'Fake QA notes',strength:4};
test('legacy IDless exact timestamps and distinct same-day values are retained after server preparation',()=>{
 const prior={checkins:[{date:'2026-09-15T08:00:00Z',score:4,energy:5},{date:'2026-09-15T20:00:00Z',score:6,energy:5}]};
 const result=persistedAccountState(prepareAccountHistorySave({...prior,name:'QA changed'},prior,now));
 assert.deepEqual(result.checkins,prior.checkins);
});
test('unknown existing malformed history remains recoverable during unrelated server save',()=>{
 const prior={workoutSessions:[{id:'legacy',notes:'original',activeSeconds:null}],checkins:[{date:'wrong',score:null,energy:7}]};
 const result=persistedAccountState(prepareAccountHistorySave({...prior,name:'QA changed'},prior,now));
 assert.equal(result.workoutHistoryReview.length,1);assert.equal(result.checkinHistoryReview.length,1);
});
test('stale client missing review arrays cannot overwrite the current account review history',()=>{
 const prior=persistedAccountState({workoutSessions:[{id:'legacy'}]});
 const result=persistedAccountState(prepareAccountHistorySave({name:'QA new',workoutSessions:[],checkins:[]},prior,now));
 assert.deepEqual(result.workoutHistoryReview,prior.workoutHistoryReview);
});
test('unrelated optional arrays, feelings, notes, nulls and manual macros are unchanged',()=>{
 const data={weightHistory:[{date:'2099-01-01',value:100}],measurementHistory:[{date:'2099-01-01',waist:80}],goalWeight:null,mealPrefs:{macroStyle:'Custom',protein:101,carbs:201,fat:61},checkins:[{date:'2026-09-15T10:00:00Z',score:4,energy:6,notes:'QA legacy',balance:3}]};
 const result=persistedAccountState(prepareAccountHistorySave(data,data,now));
 for(const key of ['weightHistory','measurementHistory','goalWeight','mealPrefs','checkins']) assert.deepEqual(result[key],data[key]);
});
test('strict new check-ins accept correct local-day metadata and reject blank IDs or negative ratings',()=>{
 assert.equal(validateNewCheckin(checkin,now),checkin);
 for(const extra of [{id:''},{score:0},{energy:11},{strength:-1},{date:'2099-01-01'},{timeZone:'bad-zone'},{localDay:'2026-09-17'}]) assert.throws(()=>validateNewCheckin({...checkin,...extra},now));
});
test('same-ID retry is idempotent; conflicting ID and second local-day submission are rejected',()=>{
 const prior={checkins:[checkin]};
 const result=persistedAccountState(prepareAccountHistorySave(prior,prior,now));assert.equal(result.checkins.length,1);
 assert.throws(()=>prepareAccountHistorySave({checkins:[{...checkin,score:8}]},prior,now));
 assert.throws(()=>prepareAccountHistorySave({checkins:[{...checkin,id:'new-id',date:'2026-09-17T02:00:00Z'}]},prior,now));
});
test('midnight, DST and different time-zone dates are derived from timestamps not supplied day flags',()=>{
 assert.equal(localDayForTimestamp('2026-01-01T01:00:00Z','America/Chicago'),'2025-12-31');
 assert.equal(localDayForTimestamp('2026-01-01T01:00:00Z','Asia/Tokyo'),'2026-01-01');
 assert.equal(localDayForTimestamp('2026-03-08T08:30:00Z','America/Chicago'),'2026-03-08');
 assert.throws(()=>prepareAccountHistorySave({checkins:[{...checkin,localDay:'2026-09-17'}]}, {},now));
});
test('server preparation rejects a new malformed check-in without mutating prior owned history',()=>{
 const prior={checkins:[checkin]};const before=JSON.stringify(prior);
 assert.throws(()=>prepareAccountHistorySave({checkins:[{date:'2026-09-17',score:-1,energy:5}]},prior,now));
  assert.equal(JSON.stringify(prior),before);
});
test('invalid time zones are validation errors, not size-limit errors; malformed new lists cannot silently disappear',()=>{
 assert.throws(()=>localDayForTimestamp(checkin.date,'not-a-zone'),TypeError);
 assert.throws(()=>prepareAccountHistorySave({checkins:{score:5}},{},now),TypeError);
 const result=persistedAccountState(prepareAccountHistorySave({name:'QA'}, {checkins:{date:'invalid',notes:'preserve'}},now));
 assert.equal(result.checkinHistoryReview.length,1);
});
test('invalid ID types and date-only legacy elapsed claims are preserved for review, never completion credit',()=>{
 const result=preserveWorkoutHistory([{...session,id:true},{...session,id:'dates-only',startedAt:'2026-09-14',completedAt:'2026-09-15'}]);
 assert.equal(result.records.length,0);assert.equal(result.review.length,2);
});
test('non-renderable title/side and invalid set values are retained in review without a history-screen crash',()=>{
 const records=[{...session,workoutTitle:{bad:'title'}},{...session,id:'side',performances:[{...session.performances[0],side:{bad:'side'}}]},{...session,id:'set',performances:[{...session.performances[0],setNumber:0}]}];
 const result=preserveWorkoutHistory(records);assert.equal(result.records.length,0);assert.equal(result.review.length,3);
});
