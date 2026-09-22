import test from 'node:test';
import assert from 'node:assert/strict';
import {projectWorkoutHistory} from '../lib/workout-history.mjs';
const now = Date.parse('2026-09-17T12:00:00Z');
const session = (id, day, reps = [8, 12]) => ({id, status:'completed', startedAt:`2026-09-${day}T10:00:00Z`, completedAt:`2026-09-${day}T10:01:00Z`, activeSeconds:30,
  performances:reps.map((n,i)=>({exerciseId:'water-row',exerciseName:'Water rows', reps:n, setNumber:i+1, recordedAt:`2026-09-${day}T10:00:30Z`}))});
test('one session and its multiple sets cannot establish improvement',()=>assert.deepEqual(projectWorkoutHistory([session('a','15')],now).improvements,[]));
test('sorts distinct sessions and compares best recorded set, not set order',()=>{
  const result=projectWorkoutHistory([session('b','16',[16]),session('a','15')],now);
  assert.equal(result.improvements[0].first,12); assert.equal(result.improvements[0].last,16);
});
test('duplicate session IDs cannot add time or progress',()=>{
 const s=session('a','15'); const result=projectWorkoutHistory([s,s],now);
 assert.equal(result.activeSeconds,30); assert.equal(result.sessions.length,1);
});
test('drafts, future records and unknown or impossible elapsed remain review-only',()=>{
 const records=[{...session('a','15'),status:'partial'},{...session('b','18')},{...session('c','15'),activeSeconds:undefined},{...session('d','15'),activeSeconds:1800}];
 const snapshot=JSON.stringify(records); const r=projectWorkoutHistory(records,now);
 assert.equal(r.sessions.length,0); assert.equal(r.review.length,4); assert.equal(JSON.stringify(records),snapshot);
});
test('side progress is separate and invalid performance timestamps are excluded',()=>{
 const a=session('a','15',[8]),b=session('b','16',[12]); a.performances[0].side='left'; b.performances[0].side='right';
 assert.equal(projectWorkoutHistory([a,b],now).improvements.length,0);
 b.performances[0].side='left'; b.performances[0].recordedAt='invalid';
 assert.equal(projectWorkoutHistory([a,b],now).improvements.length,0);
});
test('projection has no global cache or cross-account state',()=>{
 projectWorkoutHistory([session('a','15')],now); assert.equal(projectWorkoutHistory([],now).sessions.length,0);
});
test('malformed and empty performance arrays are preserved for review, not rendered as history',()=>{
 const records=[{...session('a','15'),performances:[null]},{...session('b','15'),performances:[]}];
 const result=projectWorkoutHistory(records,now); assert.equal(result.sessions.length,0);assert.equal(result.review.length,2);
});
test('unknown legacy identity and incompatible timed targets cannot establish rep trends',()=>{
 const a=session('a','15'),b=session('b','16'); delete a.performances[0].exerciseId;delete a.performances[1].exerciseId;
 assert.equal(projectWorkoutHistory([a,b],now).improvements.length,0);
 const c=session('c','15',[8]); c.performances[0].seconds=30;
 assert.equal(projectWorkoutHistory([c,b],now).improvements.length,0);
});
