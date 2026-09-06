const activityFactors={sedentary:1.2,light:1.375,moderate:1.55,very:1.725,high:1.9};
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
export const toKg=(value,unit)=>unit==="kg"?value:value/2.2046226218;
export const toCm=(value,unit)=>unit==="cm"?value:value*2.54;

export function calculateNutritionTargets(input){
  const age=Number(input.age),weightKg=toKg(Number(input.weight),input.weightUnit),heightCm=toCm(Number(input.height),input.heightUnit);
  if(!Number.isFinite(age)||age<18||age>100)throw new RangeError("Age must be between 18 and 100.");
  if(!Number.isFinite(weightKg)||weightKg<30||weightKg>360)throw new RangeError("Weight is outside the supported adult range.");
  if(!Number.isFinite(heightCm)||heightCm<120||heightCm>230)throw new RangeError("Height is outside the supported adult range.");
  const sexOffset=input.sex==="Man"?5:input.sex==="Woman"?-161:-78;
  const bmr=10*weightKg+6.25*heightCm-5*age+sexOffset;
  const factor=activityFactors[input.activity]||activityFactors.moderate;
  const tdee=bmr*factor;
  const goal=input.goal||"maintain";
  const deficit=goal==="aggressive-loss"?-Math.min(750,tdee*.25):goal==="loss"?-Math.min(500,tdee*.2):goal==="slow-loss"?-Math.min(300,tdee*.12):goal==="gain"?Math.min(350,tdee*.12):0;
  const floor=input.sex==="Man"?1500:input.sex==="Woman"?1200:1350;
  const unclamped=tdee+deficit;
  const calories=Math.round(clamp(unclamped,floor,6000)/10)*10;
  const explanation=[];
  if(unclamped<floor)explanation.push(`The formula fell below the ${floor}-calorie safety floor, so Flow capped the recommendation and recommends clinician review.`);
  if(input.bodyComposition==="muscular"||input.bodyComposition==="high-muscle")explanation.push("Scale weight was not treated as body fat; muscular build was considered separately from BMI.");
  const proteinFactor=goal==="gain"||goal==="recomposition"?1.8:goal.includes("loss")?1.6:1.4;
  const protein=Math.round(clamp(weightKg*proteinFactor,Math.min(70,weightKg*1.2),250));
  const fat=Math.round(Math.max(weightKg*.7,calories*.22/9));
  const carbCalories=Math.max(0,calories-protein*4-fat*9);
  const carbs=Math.round(carbCalories/4);
  const macroCalories=protein*4+carbs*4+fat*9;
  return {bmr:Math.round(bmr),tdee:Math.round(tdee),calories,protein,carbs,fat,fiber:Math.round(calories/1000*14),macroCalories,explanation,method:"Mifflin-St Jeor estimate adjusted for activity and goal"};
}

const aliases={
  dairy:["milk","cream","cheese","butter","yogurt","whey","casein","ghee"],
  gluten:["wheat","barley","rye","malt","flour","bread","pasta","soy sauce"],
  egg:["egg","mayonnaise","aioli","meringue"],
  peanut:["peanut","groundnut","arachis"],
  shellfish:["shrimp","prawn","crab","lobster","scallop","clam","mussel","oyster"],
  fish:["fish","salmon","tuna","cod","tilapia","sardine","anchovy","worcestershire"],
  soy:["soy","tofu","tempeh","edamame","miso","tamari"],
  sesame:["sesame","tahini"],
  pork:["pork","ham","bacon","prosciutto","pepperoni","lard"],
  alcohol:["wine","beer","bourbon","rum","vodka","cooking wine","mirin"],
};
const words=value=>String(value||"").toLowerCase().replace(/[^a-z0-9\s-]/g," ").split(/\s+/).filter(Boolean);
const contains=(text,term)=>new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}s?\\b`,`i`).test(text);
export function collectHardRestrictions(profile){
  const raw=[profile.allergies,...(profile.religiousRules||[]),...(profile.medicalRestrictions||[]),profile.customDietRule,...(profile.absoluteDislikes||[]),...(profile.householdMembers||[]).flatMap(m=>[m.allergies,m.absoluteDislikes])].filter(Boolean).join(" ").toLowerCase();
  const banned=new Set(words(raw));
  for(const [group,items] of Object.entries(aliases))if(raw.includes(group)||raw.includes(`${group}-free`))items.forEach(item=>banned.add(item));
  if(/halal|kosher|no pork/.test(raw))aliases.pork.forEach(item=>banned.add(item));
  if(/halal|no alcohol/.test(raw))aliases.alcohol.forEach(item=>banned.add(item));
  return banned;
}
export function validateRecipe(recipe,profile){
  const components=[...(recipe.ingredients||[]),...(recipe.sauces||[]),...(recipe.seasonings||[]),...(recipe.toppings||[]),...(recipe.optional||[]),...(recipe.substitutions||[])].join(" ").toLowerCase();
  const violations=[...collectHardRestrictions(profile)].filter(term=>term.length>2&&contains(components,term));
  return {allowed:violations.length===0,violations:[...new Set(violations)]};
}
export function scaleQuantity(value,fromServings,toServings){
  if(!Number.isFinite(value)||!Number.isFinite(fromServings)||!Number.isFinite(toServings)||fromServings<=0||toServings<1)throw new RangeError("Invalid serving quantity.");
  const scaled=value*toServings/fromServings;
  return scaled>=10?Math.round(scaled):Math.round(scaled*8)/8;
}
export function reconcileMacros({calories,protein,carbs,fat}){
  const fromMacros=protein*4+carbs*4+fat*9;
  const tolerance=Math.max(50,calories*.12);
  return {fromMacros,difference:Math.abs(calories-fromMacros),valid:Math.abs(calories-fromMacros)<=tolerance};
}
