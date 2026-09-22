import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkoutClock,tickWorkoutClock,pauseWorkoutClock,changeWorkoutClockPhase,workoutClockRemaining,adjustWorkoutClock,workoutClockDraft,canRestoreWorkoutDraft} from '../lib/workout-clock.mjs';
import {workoutTargetsMet,setTargetMet,appendCompletedSession} from '../lib/workout-completion.mjs';
const start=(seconds=30)=>pauseWorkoutClock(createWorkoutClock({originalTargetSeconds:seconds},0),false,0);
test('actual monotonic active time is independent of interval tick frequency',()=>{
 const clock=tickWorkoutClock(start(),1250);assert.equal(clock.activeSeconds,1.25);assert.equal(clock.movementSeconds,1.25);
 assert.equal(tickWorkoutClock(clock,5750).activeSeconds,5.75);
});
test('paused setup time is excluded and resume continues actual time',()=>{
 let clock=pauseWorkoutClock(start(),true,2500);clock=tickWorkoutClock(clock,100000);
 assert.equal(clock.activeSeconds,2.5);clock=pauseWorkoutClock(clock,false,100000);
 assert.equal(tickWorkoutClock(clock,102000).activeSeconds,4.5);
});
test('rest expiration and zero rest never create active movement',()=>{
 const clock=changeWorkoutClockPhase(tickWorkoutClock(start(),5000),{resting:true,restSeconds:0,paused:false},5000);
 assert.equal(tickWorkoutClock(clock,60000).activeSeconds,5);assert.equal(workoutClockRemaining(clock),0);
});
test('delayed timed callback clamps at selected target instead of counting idle gap as exercise',()=>{
 const clock=tickWorkoutClock(start(30),300000);
 assert.equal(clock.activeSeconds,30);assert.equal(clock.movementSeconds,30);assert.equal(workoutClockRemaining(clock),0);
});
test('rest +/- changes only remaining rest not active totals or movement target',()=>{
 let clock=changeWorkoutClockPhase(tickWorkoutClock(start(),5000),{resting:true,restSeconds:30,paused:false},5000);
 clock=adjustWorkoutClock(clock,-15,10000);assert.equal(clock.restRemaining,10);assert.equal(clock.activeSeconds,5);assert.equal(clock.selectedTargetSeconds,30);
 clock=pauseWorkoutClock(clock,true,10000);clock=adjustWorkoutClock(clock,15,50000);
 assert.equal(clock.restRemaining,25);assert.equal(clock.activeSeconds,5);
});
test('timed +/- records selected target without inventing active time',()=>{
 const clock=adjustWorkoutClock(start(30),15,5000);
 assert.equal(clock.originalTargetSeconds,30);assert.equal(clock.selectedTargetSeconds,45);assert.equal(clock.activeSeconds,5);
 assert.equal(workoutClockRemaining(clock),40);
});
test('reducing target below elapsed still requires another actual second and cannot instant-complete',()=>{
 const clock=adjustWorkoutClock(start(30),-15,25000);
 assert.equal(clock.selectedTargetSeconds,26);assert.equal(clock.activeSeconds,25);
 assert.equal(workoutClockRemaining(clock),1);assert.equal(tickWorkoutClock(clock,26000).movementSeconds,26);
});
test('paused timed adjustments do not manufacture workout time',()=>{
 let clock=pauseWorkoutClock(start(),true,5000);clock=adjustWorkoutClock(clock,-15,500000);
 assert.equal(clock.activeSeconds,5);assert.equal(clock.selectedTargetSeconds,15);
 clock=adjustWorkoutClock(clock,15,600000);assert.equal(clock.selectedTargetSeconds,30);assert.equal(clock.activeSeconds,5);
});
test('reload reconstructs clock from actual draft durations and excludes away time',()=>{
 const saved=workoutClockDraft(tickWorkoutClock(adjustWorkoutClock(start(),15,5000),10000));
 const restored=createWorkoutClock({...JSON.parse(JSON.stringify(saved)),restRemaining:saved.timeRemaining},900000);
 assert.equal(restored.activeSeconds,10);assert.equal(restored.movementSeconds,10);assert.equal(restored.selectedTargetSeconds,45);assert.equal(restored.paused,true);
 assert.equal(tickWorkoutClock(restored,1000000).activeSeconds,10);
 assert.equal(tickWorkoutClock(pauseWorkoutClock(restored,false,1000000),1001000).activeSeconds,11);
});
test('legacy draft missing elapsed movement never infers completed movement from zero countdown',()=>{
 const restored=createWorkoutClock({originalTargetSeconds:30,timeRemaining:0,activeSeconds:5},10000);
 assert.equal(restored.movementSeconds,0);assert.equal(workoutClockRemaining(restored),30);
 assert.equal(setTargetMet({seconds:30},0,restored.movementSeconds),false);
});
test('previous or skipping resets current movement without changing accumulated real active time',()=>{
 const clock=changeWorkoutClockPhase(tickWorkoutClock(start(),5000),{targetSeconds:45,paused:true},5000);
 assert.equal(clock.movementSeconds,0);assert.equal(clock.activeSeconds,5);assert.equal(clock.selectedTargetSeconds,45);
 assert.equal(tickWorkoutClock(clock,90000).activeSeconds,5);
});
test('repetition movement has no fake timed cap while counting only real started time',()=>{
 const clock=tickWorkoutClock(start(0),2500);assert.equal(clock.activeSeconds,2.5);assert.equal(workoutClockRemaining(clock),0);
});
test('modified target completion uses actual seconds and records original target identity',()=>{
 const workout={exercises:[{name:'QA timed',sets:1,seconds:30}]};
 const record={exerciseName:'QA timed',exerciseIndex:0,setNumber:1,reps:0,seconds:15,originalTargetSeconds:30,selectedTargetSeconds:15};
 assert.equal(workoutTargetsMet(workout,[record]),true);
 assert.equal(workoutTargetsMet(workout,[{...record,seconds:14}]),false);
 assert.equal(workoutTargetsMet(workout,[{...record,originalTargetSeconds:45}]),false);
 assert.equal(workoutTargetsMet(workout,[{...record,exerciseName:'Wrong exercise'}]),false);
});
test('skipped or duplicate sets never satisfy missing prescribed sets',()=>{
 const workout={exercises:[{sets:2,reps:12},{sets:1,seconds:30}]};
 const record={exerciseIndex:0,setNumber:1,reps:12};
 assert.equal(workoutTargetsMet(workout,[record,record,{exerciseIndex:1,setNumber:1,reps:0,seconds:30}]),false);
});
test('clock handles malformed prior values and backwards timestamps without negative or invented time',()=>{
 const clock=createWorkoutClock({activeSeconds:NaN,movementSeconds:-1,originalTargetSeconds:-30},5000);
 assert.equal(clock.activeSeconds,0);assert.equal(clock.movementSeconds,0);
 const live=tickWorkoutClock(pauseWorkoutClock(clock,false,5000),4000);assert.equal(live.activeSeconds,0);
 assert.equal(tickWorkoutClock(live,6000).activeSeconds,1);
});
test('partial abandoned invalid and duplicate sessions never increment history or actual totals',()=>{
 const completed={id:'qa-only',status:'completed',activeSeconds:12.5};
 const initial=[];assert.equal(appendCompletedSession(initial,{...completed,status:'partial'}),initial);
 assert.equal(appendCompletedSession(initial,{...completed,activeSeconds:0}),initial);
 const saved=appendCompletedSession(initial,completed);assert.equal(saved.length,1);
 assert.equal(appendCompletedSession(saved,completed),saved);
 assert.equal(saved.reduce((sum,item)=>sum+item.activeSeconds,0),12.5);
 assert.equal(initial.length,0);
});
test('corrupt or stale draft positions/targets are rejected without deleting the saved input',()=>{
 const workout={exercises:[{name:'QA',sets:2,seconds:30}]};
 const draft={workoutId:'qa-one',exerciseIndex:0,setNumber:1,activeSeconds:5,movementSeconds:5,timeRemaining:25,performances:[]};
 const before=JSON.stringify(draft);assert.equal(canRestoreWorkoutDraft(draft,'qa-one',workout),true);
 for(const changes of [{exerciseIndex:9},{setNumber:0},{activeSeconds:NaN},{movementSeconds:6},{originalTargetSeconds:45},{selectedTargetSeconds:-1},{performances:{}},{performances:[null]}])assert.equal(canRestoreWorkoutDraft({...draft,...changes},'qa-one',workout),false);
 assert.equal(canRestoreWorkoutDraft(draft,'other-account-workout',workout),false);assert.equal(JSON.stringify(draft),before);
});
test('zero or negative prescribed sets and targets never count as completed training',()=>{
 for(const sets of [0,-1,1.5])assert.equal(workoutTargetsMet({exercises:[{sets,reps:12}]},[]),false);
 assert.equal(setTargetMet({reps:-1},0,0),false);assert.equal(setTargetMet({seconds:-1},0,0),false);
});
test('minus near or after the deadline never increases the target or rewrites earned elapsed time',()=>{
 const near=adjustWorkoutClock(start(30),-15,29500);assert.equal(near.selectedTargetSeconds,30);assert.equal(near.activeSeconds,29.5);
 const expired=adjustWorkoutClock(start(30),-15,40000);assert.equal(expired.selectedTargetSeconds,30);assert.equal(expired.activeSeconds,30);
});
