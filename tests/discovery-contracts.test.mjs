import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeRecipeDiscovery,decodeStoreDiscovery} from '../lib/discovery-contracts.mjs';

const store={name:'Fake QA Grocery',address:'',latitude:35,longitude:-95,distance:1.2,mapUrl:'https://example.com/map'};
const recipe={id:'qa-only',title:'QA recipe',category:'Recipe',cuisine:'Global',image:'',videoId:'',videoUrl:'',sourceUrl:'',ingredients:['1 cup rice'],ingredientNames:['rice'],instructions:['Cook according to package.'],tags:[]};

test('store discovery accepts the actual nullable accuracy contract without inventing precision',()=>{
  const decoded=decodeStoreDiscovery({stores:[store],area:'QA area',accuracyMeters:null});
  assert.deepEqual(decoded.stores[0],{...store,osmId:undefined});
  assert.equal(decoded.accuracyMeters,undefined);
  assert.equal(decodeStoreDiscovery({stores:[],accuracyMeters:15}).accuracyMeters,15);
});
test('invalid stores and error responses cannot replace a good result',()=>{
  for(const value of [null,{stores:'bad'},{stores:[{...store,latitude:100}]},{stores:[{...store,latitude:''}]},{stores:[{...store,longitude:null}]},{stores:[{...store,distance:-1}]},{stores:[{...store,name:3}]},{stores:[],error:'Provider unavailable'}]) assert.throws(()=>decodeStoreDiscovery(value));
});
test('recipe discovery preserves attribution and optional data without fabricated macros or video',()=>{
  const decoded=decodeRecipeDiscovery({recipes:[{...recipe,creator:'QA creator',matchType:'exact',servings:2}]}).recipes[0];
  assert.equal(decoded.creator,'QA creator');
  assert.equal(decoded.matchType,'exact');
  assert.equal(decoded.servings,2);
  assert.equal(decoded.protein,undefined);
  assert.equal(decoded.calories,undefined);
  assert.equal(decoded.videoUrl,'');
  assert.deepEqual(decoded.ingredients,recipe.ingredients);
});
test('malformed discovery fields and API errors reject instead of becoming empty successful lists',()=>{
  for(const value of [{},{recipes:null},{recipes:[{...recipe,ingredients:[3]}]},{recipes:[{...recipe,protein:NaN}]},{recipes:[{...recipe,protein:-1}]},{recipes:[{...recipe,servings:0}]},{recipes:[{...recipe,matchType:'viral'}]},{recipes:[{...recipe,instructions:undefined}]},{recipes:[],error:'Access denied'}]) assert.throws(()=>decodeRecipeDiscovery(value));
  assert.deepEqual(decodeRecipeDiscovery({recipes:[]}),{recipes:[]});
});
