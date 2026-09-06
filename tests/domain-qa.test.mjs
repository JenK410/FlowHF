import test from "node:test";
import assert from "node:assert/strict";
import {calculateNutritionTargets,reconcileMacros,scaleQuantity,validateRecipe} from "../lib/nutrition-domain.mjs";

const personas=[
  ["short sedentary woman",{sex:"Woman",age:29,weight:105,weightUnit:"lb",height:61,heightUnit:"in",activity:"sedentary",goal:"maintain"}],
  ["muscular tall man",{sex:"Man",age:35,weight:280,weightUnit:"lb",height:76,heightUnit:"in",activity:"very",goal:"recomposition",bodyComposition:"high-muscle"}],
  ["gradual loss",{sex:"Woman",age:42,weight:350,weightUnit:"lb",height:65,heightUnit:"in",activity:"light",goal:"slow-loss"}],
  ["underweight gain",{sex:"Man",age:23,weight:135,weightUnit:"lb",height:70,heightUnit:"in",activity:"moderate",goal:"gain"}],
];
for(const [name,input] of personas)test(`nutrition matrix: ${name}`,()=>{const result=calculateNutritionTargets(input);assert.ok(result.calories>=1200&&result.calories<=6000);assert.ok(result.protein>0&&result.fat>0&&result.carbs>=0);assert.ok(reconcileMacros(result).valid);});

test("unit conversions produce equivalent recommendations",()=>{const imperial=calculateNutritionTargets({sex:"Woman",age:30,weight:154,weightUnit:"lb",height:66,heightUnit:"in",activity:"moderate",goal:"maintain"});const metric=calculateNutritionTargets({sex:"Woman",age:30,weight:69.853,weightUnit:"kg",height:167.64,heightUnit:"cm",activity:"moderate",goal:"maintain"});assert.ok(Math.abs(imperial.calories-metric.calories)<=10);});
test("unsafe and impossible inputs are rejected",()=>{assert.throws(()=>calculateNutritionTargets({sex:"Woman",age:500,weight:100,weightUnit:"lb",height:61,heightUnit:"in",activity:"sedentary",goal:"maintain"}),/Age/);assert.throws(()=>scaleQuantity(1,0,4));});
test("hard exclusions inspect sauces toppings and substitutions",()=>{const profile={allergies:"peanuts, shellfish",religiousRules:["Halal"],medicalRestrictions:["Dairy-free"]};assert.equal(validateRecipe({ingredients:["chicken"],sauces:["peanut sauce"],optional:["parmesan"],substitutions:["bacon"]},profile).allowed,false);assert.deepEqual(validateRecipe({ingredients:["chickpeas","rice"],seasonings:["cumin"]},profile),{allowed:true,violations:[]});});
test("household allergy overrides a favorite",()=>{const profile={favorites:["pad thai"],householdMembers:[{allergies:"peanut"}]};assert.equal(validateRecipe({ingredients:["rice noodles"],toppings:["crushed peanuts"]},profile).allowed,false);});
test("serving scaling is proportional and kitchen friendly",()=>{assert.equal(scaleQuantity(.5,2,6),1.5);assert.equal(scaleQuantity(1/3,1,2),.625);assert.equal(scaleQuantity(10,4,6),15);});
