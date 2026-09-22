import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {SESSION_LENGTHS,sessionBudget,exerciseArea,workoutDose,estimateWorkoutSeconds,personalizeExercises} from '../lib/workout-personalization.mjs';
import {persistedAccountState} from '../lib/account-state.mjs';
const names=['Bodyweight squat','Dumbbell row','Floor dead bug','Hip bridge','Standing mobility rotation','Forward walking', ...Array.from({length:12},(_,i)=>`Leg movement ${i}`)];
const exercises=names.map(name=>({name,sets:3,reps:12,rest:30,target:'old',why:'old',equipment:'None'}));
test('every session length fits its selected budget and longer sessions include more work',()=>{
  const seconds=SESSION_LENGTHS.map(sessionLength=>{
    const selected=personalizeExercises(exercises,{sessionLength,activity:'Active',experience:'Advanced'});
    const estimated=estimateWorkoutSeconds(selected);
    assert.ok(estimated<=sessionBudget(sessionLength)*60);
    return estimated;
  });
  for(let i=1;i<seconds.length;i++) assert.ok(seconds[i]>seconds[i-1]);
});
test('experience and activity independently constrain starting volume',()=>{
  const beginner=workoutDose('Active','Completely new');
  const advanced=workoutDose('Active','Advanced');
  assert.ok(beginner.sets<advanced.sets);
  assert.ok(beginner.reps<advanced.reps);
  assert.equal(workoutDose('Sedentary','Advanced').sets,2);
  assert.ok(workoutDose('Lightly active','Advanced').sets<advanced.sets);
});
test('explicit goals rank compatible candidates, without sex or weight stereotypes',()=>{
  const profile={goal:'Build my back',activity:'Active',experience:'Beginner',sessionLength:'15–20 min'};
  const a=personalizeExercises(exercises,{...profile,sex:'Woman',weight:50});
  const b=personalizeExercises(exercises,{...profile,sex:'Man',weight:150});
  assert.equal(a[0].name,'Dumbbell row');
  assert.deepEqual(a,b);
  assert.ok(a.every(ex=>ex.target===exerciseArea(ex.name)));
});
test('session choice persists and generator/profile signature uses it',async()=>{
  const original={sessionLength:'40–50 min'};
  assert.equal(persistedAccountState(original,{userId:'qa'}).sessionLength,original.sessionLength);
  const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(source,/set=\{\(sessionLength\) => setDraft\(\{ \.\.\.draft, sessionLength \}\)\}/);
  assert.match(source,/sessionLength: value.sessionLength/);
  assert.match(source,/duration: Math.max\(1, Math.round\(estimateWorkoutSeconds\(personalized\) \/ 60\)\)/);
});
test('empty compatible catalog never fabricates an exercise',()=>{
  assert.deepEqual(personalizeExercises([],{goal:'back'}),[]);
});
