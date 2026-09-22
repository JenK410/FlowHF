import test from 'node:test';
import assert from 'node:assert/strict';
import {replaceWorkoutRecord,selectedWorkoutRecord,workoutRecordKey} from '../lib/workout-records.mjs';
test('editing replaces only the selected workout without duplicate records or mutated siblings',()=>{
  const a={id:'a',title:'One',exercises:[]},b={id:'b',title:'Two',exercises:[]};
  const replacement={id:'b',title:'Edited',exercises:[{name:'Row'}]};
  const next=replaceWorkoutRecord([a,b],'b',replacement);
  assert.equal(next.length,2);
  assert.equal(next[0],a);
  assert.equal(next[1],replacement);
  assert.equal(b.title,'Two');
});
test('selected IDs launch exactly that record; stale IDs never silently launch the first workout',()=>{
  const plan=[{id:'home',title:'Home Flow 1'},{id:'qa',title:'QA Test Workout'}];
  assert.equal(selectedWorkoutRecord(plan,'qa').title,'QA Test Workout');
  assert.equal(selectedWorkoutRecord(plan,'removed'),null);
  assert.equal(selectedWorkoutRecord([{title:'Legacy'}],'legacy-0').id,'legacy-0');
});
test('legacy selection remains addressable and a stale ID cannot overwrite another workout',()=>{
  const legacy={title:'Legacy',exercises:[]};
  assert.equal(workoutRecordKey(legacy,0),'legacy-0');
  assert.throws(()=>replaceWorkoutRecord([legacy],'missing',{}),RangeError);
  assert.equal(replaceWorkoutRecord([legacy],'legacy-0',{id:'legacy-0',title:'Edited'}).length,1);
});
