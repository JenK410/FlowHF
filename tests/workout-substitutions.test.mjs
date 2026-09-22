import test from 'node:test';
import assert from 'node:assert/strict';
import {substitutionChoices,substituteExercise,exerciseIdentity} from '../lib/workout-substitutions.mjs';
const profile={environments:['Chair','Resistance bands'],experience:'Beginner',activity:'Sedentary',mobilityLevel:'Chair preferred'};
const exercise={name:'Water rows',sets:3,reps:12,rest:30};
test('explicit aliases have stable IDs; unknown exercises have no guessed equivalence',()=>{
 assert.equal(exerciseIdentity('Wall push-up'),'wall-push-up'); assert.equal(exerciseIdentity('mystery row'),null);
 assert.equal(substitutionChoices({name:'mystery row'},profile).choices.length,0);
});
test('equipment, mobility, movement family and experience constrain replacements',()=>{
 assert.deepEqual(substitutionChoices(exercise,profile).choices.map(e=>e.id),['band-chair-row']);
 assert.equal(substitutionChoices(exercise,{...profile,environments:['Chair']}).choices.length,0);
 assert.equal(substitutionChoices(exercise,{...profile,mobilityLevel:'Bed-based'}).choices.length,0);
 assert.equal(substitutionChoices({name:'Bodyweight squat'},profile).choices.some(e=>e.family==='horizontal-row'),false);
});
test('free-text limitations and pregnancy require review, never an inferred clearance',()=>{
 for(const extra of [{movementsToAvoid:'shoulder pain'},{pregnancyStatus:'Pregnant'},{pregnancyStatus:'Postpartum'}])
 assert.equal(substitutionChoices(exercise,{...profile,...extra}).choices.length,0);
});
test('swap changes only selected exercise, preserves ID, original input and records provenance',()=>{
 const other={name:'Bed heel slide',sets:2,reps:8,rest:30};
 const workout={id:'custom-qa',title:'QA',exercises:[exercise,other]}; const before=JSON.stringify(workout);
 const result=substituteExercise(workout,0,'band-chair-row',profile);
 assert.equal(result.id,workout.id); assert.equal(result.exercises[1],other); assert.equal(JSON.stringify(workout),before);
 assert.equal(result.exercises[0].sets,2); assert.equal(result.exercises[0].reps,10);
 assert.equal(result.exercises[0].substitution.fromName,'Water rows');
 assert.equal(JSON.parse(JSON.stringify(result)).exercises[0].exerciseId,'band-chair-row');
});
test('unfinished workout and incompatible selected replacement are blocked',()=>{
 const workout={id:'a',exercises:[exercise]};
 assert.throws(()=>substituteExercise(workout,0,'band-chair-row',profile,'a'));
 assert.throws(()=>substituteExercise(workout,0,'goblet-squat',profile));
});
test('timed and invalid prescriptions never become repetition alternatives',()=>{
 for(const extra of [{seconds:30},{sets:0},{sets:NaN},{reps:-1},{rest:-1}])
 assert.equal(substitutionChoices({...exercise,...extra},profile).choices.length,0);
});
test('reordered exercises use the selected current index and update planned duration',()=>{
 const other={name:'Bed heel slide',sets:2,reps:8,rest:30};
 const workout={id:'reordered',duration:30,exercises:[other,exercise]};
 const result=substituteExercise(workout,1,'band-chair-row',profile);
 assert.equal(result.exercises[0],other);assert.equal(result.exercises[1].name,'Seated chair row with band');
 assert.ok(result.duration>0 && result.duration<30); assert.equal(workout.duration,30);
});
