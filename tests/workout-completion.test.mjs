import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTargetMet,workoutTargetsMet} from '../lib/workout-completion.mjs';
test('partial repetitions and timed work cannot be inflated to the target',()=>{
  assert.equal(setTargetMet({reps:12},1,0),false);
  assert.equal(setTargetMet({seconds:45},0,10),false);
  assert.equal(setTargetMet({reps:12},12,0),true);
  assert.equal(setTargetMet({seconds:45},0,45),true);
});
test('every prescribed set must have a real target-met record, including the final zero-rest set',()=>{
  const workout={exercises:[{reps:12,sets:2},{seconds:30,sets:1}]};
  const records=[{exerciseIndex:0,setNumber:1,reps:12},{exerciseIndex:0,setNumber:2,reps:12}];
  assert.equal(workoutTargetsMet(workout,records),false);
  assert.equal(workoutTargetsMet(workout,[...records,{exerciseIndex:1,setNumber:1,reps:0,seconds:29}]),false);
  assert.equal(workoutTargetsMet(workout,[...records,{exerciseIndex:1,setNumber:1,reps:0,seconds:30}]),true);
  assert.equal(workoutTargetsMet(workout,[records[0],records[0],{exerciseIndex:1,setNumber:1,seconds:30}]),false);
});
test('player cancels delayed completion on pause and records actual counted values',async()=>{
  const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(source,/Math.max\(repsCompleted, ex.reps\)/);
  assert.match(source,/const seconds = ex.seconds \? actualClock.movementSeconds : 0/);
  assert.match(source,/setTimeout\(\(\) => done\(next\), 350\)/);
  assert.match(source,/\}, \[ei, setNo, paused, exitOpen, autoProgress\]\)/);
  assert.match(source,/setCompletionReady\(workoutTargetsMet\(workout, records\)\)/);
  assert.match(source,/else advance\(records\)/);
});
