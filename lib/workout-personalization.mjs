export const SESSION_LENGTHS = ['15–20 min', '25–35 min', '40–50 min', '60+ min'];
const budgets = [20, 35, 50, 60];
export function sessionBudget(value) {
  const index = SESSION_LENGTHS.indexOf(value);
  return index < 0 ? 35 : budgets[index];
}
export function exerciseArea(name) {
  if (/row|lat pull|reverse.*fly|back sweep|wall angel/i.test(name)) return 'Back · posture';
  if (/dead bug|bird dog|brace|abdominal|knee tuck|vacuum/i.test(name)) return 'Core · stability';
  if (/press|push|curl|arm/i.test(name)) return 'Upper body · strength';
  if (/hip|glute|kick.back|clamshell|bridge/i.test(name)) return 'Hips · glutes';
  if (/walk|dance|grapevine/i.test(name)) return 'Full body · endurance';
  if (/stretch|mobility|rotation/i.test(name)) return 'Mobility · flexibility';
  return 'Lower body · balance';
}
export function workoutDose(activity, experience) {
  const level = /advanced/i.test(experience) ? 3 : /intermediate/i.test(experience) ? 2 : /beginner/i.test(experience) ? 1 : 0;
  const cap = /sedentary/i.test(activity) ? 2 : /light/i.test(activity) ? 3 : 4;
  return { sets: Math.min([2,2,3,4][level],cap), reps:[8,10,12,14][level], seconds:[25,30,40,45][level], rest:level===0 ? 45 : 30 };
}
export function estimateWorkoutSeconds(exercises) {
  return exercises.reduce((total, ex) => total + ex.sets * (ex.seconds || ex.reps * 4) + Math.max(0,ex.sets-1)*ex.rest + 20,0);
}
export function personalizeExercises(exercises, profile) {
  const dose=workoutDose(profile.activity,profile.experience);
  const goal=String(profile.goal || '').toLowerCase();
  const areas=(profile.bodyAreas || []).join(' ').toLowerCase();
  const desired=goal+' '+areas;
  const ranked=exercises.map((exercise,index)=>({exercise,index,score:
    (/back/.test(desired) && /Back/.test(exerciseArea(exercise.name)) ? 3 : 0) +
    (/hip|glute/.test(desired) && /Hips/.test(exerciseArea(exercise.name)) ? 3 : 0) +
    (/core|waist/.test(desired) && /Core/.test(exerciseArea(exercise.name)) ? 3 : 0) +
    (/mobility|flexibility/.test(desired) && /Mobility/.test(exerciseArea(exercise.name)) ? 3 : 0) +
    (/endurance|walking/.test(desired) && /endurance/.test(exerciseArea(exercise.name)) ? 3 : 0)
  })).sort((a,b)=>b.score-a.score || a.index-b.index);
  const selected=[];
  const budget=sessionBudget(profile.sessionLength)*60;
  for (const {exercise} of ranked) {
    const updated={...exercise,sets:dose.sets,rest:dose.rest,target:exerciseArea(exercise.name),
      ...(exercise.seconds ? {seconds:dose.seconds} : {reps:dose.reps})};
    if (selected.length && estimateWorkoutSeconds([...selected,updated])>budget) break;
    selected.push(updated);
  }
  return selected;
}
