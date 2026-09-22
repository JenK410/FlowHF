import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateRecipeNutrition,normalizeRecipeMetadata,parseRecipeYield,parseRecipeMinutes,recipeInstructions,schemaRecipeMetadata,creatorDescriptionMetadata,resolveRecipeIdentity,captureScheduledRecipeSources} from '../lib/recipe-metadata.mjs';
import {decodeRecipeDiscovery} from '../lib/discovery-contracts.mjs';
test('yield parser keeps fractional serving counts but does not invent yield from cookies or package sizes',()=>{
 for(const value of [2,'2 servings','Serves: 2'])assert.equal(parseRecipeYield(value),2);
 assert.equal(parseRecipeYield('1.5 portions'),1.5);
 for(const value of ['1 loaf','12 cookies','2 (15oz) cans','4–6 servings',null,0,-1])assert.equal(parseRecipeYield(value),null);
});
test('ISO cooking durations retain hours minutes and seconds without zero defaults',()=>{
 assert.equal(parseRecipeMinutes('PT1H30M'),90);assert.equal(parseRecipeMinutes('PT30S'),.5);
 assert.equal(parseRecipeMinutes('15 minutes'),15);assert.equal(parseRecipeMinutes('PT0M'),0);
 assert.equal(parseRecipeMinutes(undefined),null);assert.equal(parseRecipeMinutes('overnight'),null);
});
test('nested instruction sections preserve every ordered step without turning headings into steps',()=>{
 const result=recipeInstructions([{ '@type':'HowToSection',name:'Cook',itemListElement:[{text:'Brown chicken.'},{text:'Simmer sauce.'}]},{text:'Serve warm.'}]);
 assert.deepEqual(result,['Brown chicken.','Simmer sauce.','Serve warm.']);
});
test('schema nutrition respects quantities, nutrient units, serving basis and missing fields',()=>{
 const result=schemaRecipeMetadata({recipeYield:'4 servings',prepTime:'PT10M',cookTime:'PT20M',nutrition:{servingSize:'1 serving',calories:'400 kcal',proteinContent:'30 g',sodiumContent:'0.5 g',potassiumContent:'600 mg'}});
 assert.equal(result.servings,4);assert.equal(result.protein,30);assert.equal(result.sodium,500);assert.equal(result.fiber,null);
 assert.equal(result.nutritionBasis,'per-serving');assert.equal(result.cookMinutes,20);
 assert.equal(schemaRecipeMetadata({nutrition:{calories:'400 kcal'}}).nutritionBasis,'unknown');
});
test('creator description requires explicit per-serving nutrition context and measured yield',()=>{
 const result=creatorDescriptionMetadata('Serves: 4\nPrep: 10 minutes\nMacros per serving\nCalories: 400 kcal\nProtein: 35 g\nSodium: 500 mg');
 assert.equal(result.servings,4);assert.equal(result.prepMinutes,10);assert.equal(result.calories,400);assert.equal(result.protein,35);assert.equal(result.sodium,500);
 assert.equal(creatorDescriptionMetadata('protein: 35 g\nUse protein powder.').protein,null);
 assert.equal(creatorDescriptionMetadata('Makes 12 cookies').servings,null);
});
const rows=[{key:'chicken',dimension:'mass',basisQuantity:100,source:'QA fixture only',calories:160,protein:30,carbs:0,fat:4,fiber:0,sodium:60,potassium:300},
 {key:'rice',dimension:'mass',basisQuantity:100,source:'QA fixture only',calories:350,protein:7,carbs:75,fat:1,fiber:1,sodium:2,potassium:100}];
test('complete measured ingredient data calculates each nutrient by original yield',()=>{
 const result=calculateRecipeNutrition({ingredients:['400 g chicken','200 g rice'],servings:4},rows);
 assert.equal(result.perServing.calories,335);assert.equal(result.perServing.protein,33.5);assert.equal(result.perServing.carbs,37.5);
 assert.equal(result.perServing.sodium,61);assert.equal(result.perServing.potassium,350);
 assert.deepEqual(result.coverage.calories,{matched:2,total:2});
});
test('scaling original recipe quantities and yield preserves per-serving nutrients',()=>{
 const one=calculateRecipeNutrition({ingredients:['400 g chicken','200 g rice'],servings:4},rows);
 const two=calculateRecipeNutrition({ingredients:['200 g chicken','100 g rice'],servings:2},rows);
 assert.deepEqual(one.perServing,two.perServing);
});
test('missing ingredient data is explicit incomplete coverage, never a full or zero total',()=>{
 const result=calculateRecipeNutrition({ingredients:['400 g chicken','1 tsp oil'],servings:4},rows);
 assert.equal(result.perServing.calories,null);assert.deepEqual(result.coverage.calories,{matched:1,total:2});
 assert.equal(calculateRecipeNutrition({ingredients:['400 g chicken'],servings:0},rows).perServing.protein,null);
});
test('unknown density volume cannot consume a mass nutrient row',()=>{
 const result=calculateRecipeNutrition({ingredients:['1 cup rice'],servings:1},rows);
 assert.equal(result.perServing.calories,null);
});
test('cooked versus raw nutrient preparation cannot be silently interchanged',()=>{
 assert.equal(calculateRecipeNutrition({ingredients:['100 g cooked chicken'],servings:1},rows).perServing.calories,null);
 assert.equal(calculateRecipeNutrition({ingredients:['100 g cooked chicken'],servings:1},[{...rows[0],preparation:'cooked'}]).perServing.calories,160);
});
test('uncited or unmeasured nutrient rows cannot become reliable totals',()=>{
 assert.equal(calculateRecipeNutrition({ingredients:['100 g chicken'],servings:1},[{...rows[0],source:''}]).perServing.calories,null);
 assert.equal(calculateRecipeNutrition({ingredients:['chicken to taste'],servings:1},rows).perServing.protein,null);
});
test('reported nutrients require source and confirmed per-serving basis; missing is not zero',()=>{
 const source={ingredients:['100 g chicken'],servings:1,calories:200,protein:0,nutritionDataSource:'QA reported',nutritionBasis:'per-serving',nutritionKnown:['calories']};
 const result=normalizeRecipeMetadata(source);assert.equal(result.perServing.calories,200);assert.equal(result.perServing.protein,null);
 assert.equal(normalizeRecipeMetadata({...source,nutritionBasis:'unknown'}).perServing.calories,null);
 assert.equal(normalizeRecipeMetadata({...source,nutritionDataSource:''}).perServing.calories,null);
 assert.equal(normalizeRecipeMetadata({...source,nutritionKnown:['protein']}).perServing.protein,0);
});
test('legacy zero timing is unknown but explicit zero-cook method is known',()=>{
 assert.equal(normalizeRecipeMetadata({prepMinutes:0,cookMinutes:0}).cookMinutes,null);
 assert.equal(normalizeRecipeMetadata({prepMinutes:5,cookMinutes:0,cookMinutesKnown:true}).totalMinutes,5);
});
test('video presence and same title are insufficient; verified video must share exact recipe ID',()=>{
 const source={id:'qa-1',title:'QA recipe',videoId:'abcdefghijk'};
 assert.equal(normalizeRecipeMetadata(source).videoMatches,false);
 assert.equal(normalizeRecipeMetadata({...source,videoMatchVerified:true,videoRecipeId:'qa-other'}).videoMatches,false);
 assert.equal(normalizeRecipeMetadata({...source,videoMatchVerified:true,videoRecipeId:'qa-1'}).videoMatches,false);
 assert.equal(normalizeRecipeMetadata(source,[],[{recipeId:'qa-1',videoId:'abcdefghijk',reviewedBy:'QA fixture only',reviewedAt:'2026-09-17T12:00:00Z'}]).videoMatches,true);
});
test('discovery adapter preserves exact metadata including unknown fields instead of fabricated nutrition',()=>{
 const source={id:'qa-1',title:'QA',category:'QA',cuisine:'QA',image:'',videoId:'',videoUrl:'',sourceUrl:'https://example.invalid/qa',ingredients:['100 g chicken'],ingredientNames:['chicken'],instructions:['Cook chicken.'],tags:[],servings:null,calories:null,protein:30,nutritionBasis:'unknown',nutritionDataSource:'QA source',prepMinutes:10,cookMinutes:null};
 const result=decodeRecipeDiscovery({recipes:[source]}).recipes[0];assert.equal(result.servings,undefined);assert.equal(result.calories,undefined);assert.equal(result.protein,30);assert.equal(result.prepMinutes,10);assert.equal(result.nutritionBasis,'unknown');
});
test('calculation and normalization never overwrite person-entered nutrition targets or source records',()=>{
 const profile={macroMode:'custom',customMacros:{protein:140,carbs:200,fat:70}};
 const source={ingredients:['100 g chicken'],servings:1};const before=JSON.stringify({profile,source,rows});
 normalizeRecipeMetadata(source,rows);assert.equal(JSON.stringify({profile,source,rows}),before);
});
test('same-named recipe variants require exact ID and never borrow another ingredient list',()=>{
 const records=[{id:'one',title:'QA dinner',ingredients:['rice']},{id:'two',title:'QA dinner',ingredients:['chicken']}];
 assert.equal(resolveRecipeIdentity('QA dinner',undefined,records).status,'ambiguous');
 assert.deepEqual(resolveRecipeIdentity('QA dinner','two',records).source.ingredients,['chicken']);
 assert.equal(resolveRecipeIdentity('QA dinner','missing',records).status,'missing');
 assert.equal(resolveRecipeIdentity('wrong title','one',records).status,'title-mismatch');
});
test('saved original source wins over transient same-ID provider updates',()=>{
 const saved={id:'one',title:'QA dinner',ingredients:['rice']};
 assert.deepEqual(resolveRecipeIdentity('QA dinner','one',[saved,{...saved,ingredients:['peanut']}]).source.ingredients,['rice']);
});
test('generated schedule captures exact source metadata for refresh without changing unrelated slots',()=>{
 const records=[{id:'one',title:'QA dinner',servings:4,ingredients:['100 g chicken'],prepMinutes:5,sourceUrl:'https://example.invalid/qa'}];
 const schedule=[['','','QA dinner'],['Other meal']];const before=JSON.stringify({records,schedule});
 const captured=captureScheduledRecipeSources(schedule,records);assert.deepEqual(captured.mealRecipeIds,{'0:2':'one'});
 const restored=JSON.parse(JSON.stringify(captured));assert.equal(restored.snapshots[0].prepMinutes,5);
 assert.equal(resolveRecipeIdentity('QA dinner',restored.mealRecipeIds['0:2'],restored.snapshots).source.servings,4);
 assert.equal(JSON.stringify({records,schedule}),before);
});
