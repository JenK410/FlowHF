import {isExerciseCompatibleWithMobility} from './workout-mobility.mjs';
import {workoutDose,estimateWorkoutSeconds} from './workout-personalization.mjs';

// Deliberately bounded, reviewed movement families. Not name-based equivalence.
export const SUBSTITUTION_CATALOG = Object.freeze([
  {id:'wall-push-up',name:'Standing wall push-up',aliases:['Wall push-up'],family:'horizontal-press',target:'Chest · triceps',environment:'Standing only',gear:'Wall',level:0},
  {id:'band-chest-press',name:'Band chest press',aliases:[],family:'horizontal-press',target:'Chest · triceps',environment:'Chair',gear:'Resistance bands',level:0},
  {id:'knee-push-up',name:'Modified knee push-up',aliases:['Knee push-up'],family:'horizontal-press',target:'Chest · triceps',environment:'Floor',gear:'Bodyweight',level:1},
  {id:'band-chair-row',name:'Seated chair row with band',aliases:[],family:'horizontal-row',target:'Back · arms',environment:'Chair',gear:'Resistance bands',level:0},
  {id:'dumbbell-row',name:'One-arm dumbbell row',aliases:[],family:'horizontal-row',target:'Back · arms',environment:'Standing only',gear:'Dumbbells',level:1},
  {id:'cable-row',name:'Seated cable row',aliases:[],family:'horizontal-row',target:'Back · arms',environment:'Gym',gear:'Machines',level:0},
  {id:'water-row',name:'Water rows',aliases:[],family:'horizontal-row',target:'Back · arms',environment:'Water / pool',gear:'Water resistance',level:0},
  {id:'bodyweight-squat',name:'Bodyweight squat',aliases:[],family:'squat',target:'Legs · glutes',environment:'Standing only',gear:'Bodyweight',level:1},
  {id:'chair-sit-stand',name:'Chair sit-to-stand',aliases:[],family:'squat',target:'Legs · glutes',environment:'Chair',gear:'Chair',level:0},
  {id:'goblet-squat',name:'Dumbbell goblet squat',aliases:[],family:'squat',target:'Legs · glutes',environment:'Standing only',gear:'Dumbbells',level:1},
]);
export function exerciseIdentity(name) {
  const text=String(name || '').trim().toLowerCase();
  return SUBSTITUTION_CATALOG.find(e=>[e.name,...e.aliases].some(n=>n.toLowerCase()===text))?.id || null;
}
const cues = {
  'wall-push-up':'Place palms on a sturdy wall at chest height. Step back, keep your body straight, bend elbows to approach the wall, then exhale as you press away.',
  'band-chest-press':'Sit on a stable chair. Place an intact band behind your upper back, hold ends at chest height, and exhale while pressing forward. Return slowly.',
  'knee-push-up':'On a padded floor, support yourself on hands and knees. Keep hips and shoulders aligned, bend elbows to lower your chest, then exhale to press up.',
  'band-chair-row':'Sit tall on a stable chair. Secure an intact band under both feet, hold its ends, and pull elbows back alongside your ribs. Exhale on the pull and return slowly.',
  'dumbbell-row':'Support one hand on a sturdy surface, hinge at the hips with a neutral back, and pull the dumbbell toward your hip. Exhale on the pull; lower slowly.',
  'cable-row':'Sit at a rowing machine with feet supported and a light load. Keep your torso tall, pull the handle toward your lower ribs, exhale, then return slowly.',
  'water-row':'Stand securely in shallow water. Extend hands forward beneath the surface and sweep elbows back toward your ribs. Exhale on the pull; avoid shrugging.',
  'bodyweight-squat':'Stand with feet comfortably apart. Bend knees and hips within a comfortable range, keep heels grounded, then exhale as you stand.',
  'chair-sit-stand':'Place a stable chair against a wall. Sit near the front with feet grounded, lean slightly forward, then stand and lower slowly. Use arm support if needed.',
  'goblet-squat':'Hold a light dumbbell at your chest. Bend knees and hips within a comfortable range with heels grounded, then exhale as you stand.',
};
export function substitutionChoices(exercise, profile = {}) {
  if (exercise?.seconds || !Number.isInteger(exercise?.sets) || exercise.sets < 1 || exercise.sets > 30 ||
      !Number.isInteger(exercise?.reps) || exercise.reps < 1 || exercise.reps > 1000 ||
      !Number.isFinite(exercise?.rest) || exercise.rest < 0 || exercise.rest > 900)
    return {choices:[],reason:'This exercise needs valid repetition-based prescription details before a reviewed replacement can be offered.'};
  const source=SUBSTITUTION_CATALOG.find(e=>e.id===exerciseIdentity(exercise?.name));
  if (!source) return {choices:[],reason:'No reviewed equivalent is available for this exercise yet.'};
  if (String(profile.movementsToAvoid || '').trim() || ['Pregnant','Postpartum','Prefer not to say'].includes(profile.pregnancyStatus))
    return {choices:[],reason:'Your movement limitations or pregnancy preferences require individual review before suggesting a replacement. Keep your clinician-approved movements.'};
  const environments=profile.environments || [];
  const mobility=profile.mobilityLevel || 'Full mobility';
  const level=/advanced|intermediate/i.test(profile.experience || '') ? 2 : /beginner/i.test(profile.experience || '') ? 1 : 0;
  const choices=SUBSTITUTION_CATALOG.filter(e=>e.id!==source.id && e.family===source.family && e.level<=level &&
    isExerciseCompatibleWithMobility(e.name,mobility) &&
    (environments.includes(e.environment) || (e.environment==='Standing only' && environments.some(v=>['Home','Gym','Outdoors','Standing only'].includes(v)))) &&
    (['Bodyweight','Wall','Chair','Water resistance'].includes(e.gear) || environments.includes(e.gear)));
  return {choices,reason:choices.length ? '' : 'No reviewed equivalent matches your selected location, equipment, experience, and mobility. Edit your preferences only if your actual setup has changed.'};
}
export function substituteExercise(workout, index, replacementId, profile, partialWorkoutId) {
  if (partialWorkoutId && partialWorkoutId===workout.id) throw new Error('Resume or end this unfinished workout before changing it.');
  if (!Number.isInteger(index) || !workout.exercises?.[index]) throw new Error('This exercise is no longer available.');
  const original=workout.exercises[index];
  const candidate=substitutionChoices(original,profile).choices.find(e=>e.id===replacementId);
  if (!candidate) throw new Error('This replacement is not compatible with your current preferences.');
  const dose=workoutDose(profile.activity,profile.experience);
  const exercises=workout.exercises.map((e,i)=>i!==index ? e : {...e,
    exerciseId:candidate.id,name:candidate.name,equipment:candidate.gear,target:candidate.target,
    sets:Math.min(Math.max(1,e.sets),dose.sets),
    ...(e.seconds ? {seconds:Math.min(e.seconds,dose.seconds)} : {reps:Math.min(Math.max(1,e.reps || dose.reps),dose.reps)}),
    rest:Math.max(e.rest,dose.rest),
    cue:cues[candidate.id],modification:'Use a smaller comfortable range and lighter resistance. Stop if there is pain; do not force the movement.',
    why:'Selected by you as a reviewed alternative in the same movement family.',
    substitution:{fromName:original.name,fromId:original.exerciseId || exerciseIdentity(original.name),selectedAt:new Date().toISOString()},
  });
  return {...workout,exercises,duration:Math.ceil(estimateWorkoutSeconds(exercises)/60)};
}
