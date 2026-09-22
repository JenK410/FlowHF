import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroceryBasket,measuredIngredient,priceGroceryBasket,groceryIsChecked,toggleGroceryChecked} from '../lib/grocery-basket.mjs';
const recipe = (ingredients, servings=4) => ({title:'QA dinner',ingredients,servings});
const basket = (ingredients,pantry=[],servings=4,selectedServings=4) => buildGroceryBasket([{recipe:recipe(ingredients,servings),selectedServings}],pantry,{});
test('fractional household servings scale original yield and preserve inputs',()=>{
 const source=recipe(['1 1/2 cups rice','400 g chicken']);
 const before=JSON.stringify(source);
 const result=buildGroceryBasket([{recipe:source,selectedServings:2}],[],{});
 assert.equal(result.items.find(x=>x.key==='chicken').quantity,200);
 assert.ok(Math.abs(result.items.find(x=>x.key==='rice').quantity-177.441177375)<1e-6);
 assert.equal(JSON.stringify(source),before);
});
test('mass units merge case/plurals while unrelated ingredients remain distinct',()=>{
 const result=basket(['1 kg chicken','500 g Chicken','2 onions','1 Onion','100 g chicken stock']);
 assert.equal(result.items.find(x=>x.key==='chicken').quantity,1500);
 assert.equal(result.items.find(x=>x.key==='onion').quantity,3);
 assert.equal(result.items.find(x=>x.key==='chicken stock').quantity,100);
});
test('known volume conversion merges only within dimension',()=>{
 const result=basket(['1 tbsp oil','3 tsp oil','100 g oil']);
 assert.equal(result.items.length,2);
 assert.ok(Math.abs(result.items.find(x=>x.dimension==='volume').quantity-29.5735295625)<1e-6);
});
test('curated food plurals and cannellini misspellings merge without arbitrary stemming',()=>{
 const result=basket(['100 g cannenelli beans','200 g cannellini bean','2 potatoes','1 potato','100 g hummus']);
 assert.equal(result.items.find(x=>x.key==='cannellini bean').quantity,300);
 assert.equal(result.items.find(x=>x.key==='potato').quantity,3);
 assert.equal(result.items.find(x=>x.key==='hummus').quantity,100);
});
test('pantry subtracts once after repeated cooking occurrences aggregate',()=>{
 const source=recipe(['400 g chicken']); const pantry=['500 g chicken'];
 const result=buildGroceryBasket([{recipe:source,selectedServings:4},{recipe:source,selectedServings:4}],pantry,{});
 assert.equal(result.items[0].quantity,300);
 assert.deepEqual(pantry,['500 g chicken']);
 assert.deepEqual(result,buildGroceryBasket([{recipe:source,selectedServings:4},{recipe:source,selectedServings:4}],pantry,{}));
});
test('unknown pantry amount remains review instead of assuming enough owned food',()=>{
 const item=basket(['400 g chicken'],['chicken']).items[0];
 assert.equal(item.state,'unknown');assert.equal(item.quantity,400);
 assert.equal(basket(['400 g chicken'],['500 g chicken']).items[0].state,'owned');
});
test('mass versus volume pantry cannot subtract without density',()=>{
 const item=basket(['1 cup rice'],['100 g rice']).items[0];
 assert.equal(item.state,'unknown');assert.equal(item.pantryQuantity,0);
});
test('unknown quantities ranges and units remain explicit, no invented single item',()=>{
 for(const text of ['salt to taste','1–2 eggs','2 handfuls spinach','1 pint milk','2 jars sauce'])assert.equal(measuredIngredient(text).quantity,null);
 const item=basket(['salt to taste']).items[0];assert.equal(item.state,'unknown');assert.match(item.label,/confirm quantity/);
});
test('unknown or invalid original yield is not silently treated as one serving',()=>{
 for(const yieldCount of [0,null,undefined,-1]){
  const result=buildGroceryBasket([{recipe:{title:'QA',ingredients:['400 g chicken'],servings:yieldCount},selectedServings:4}],[],{});
  assert.equal(result.items[0].quantity,null);assert.ok(result.notices.length);
 }
});
test('one recipe scope does not import unrelated source records; accounts stay isolated',()=>{
 const first=basket(['400 g chicken']);const second=basket(['2 eggs']);
 assert.equal(first.items.length,1);assert.equal(first.items[0].key,'chicken');
 assert.equal(second.items[0].key,'egg');assert.equal(first.items[0].key,'chicken');
});
test('restriction validation excludes prohibited recipe components before basket',()=>{
 const result=buildGroceryBasket([{recipe:{...recipe(['400 g chicken']),toppings:['peanut']},selectedServings:4}],[],{allergies:['Peanut']});
 assert.equal(result.items.length,0);assert.ok(result.notices.length);
});
test('price uses exact package quantity with rounding and explicit known fees',()=>{
 const items=basket(['600 g chicken']).items;
 const result=priceGroceryBasket(items,[{key:'chicken',dimension:'mass',packageQuantity:500,packagePrice:4,source:'QA quote'}],{delivery:2,tip:1,tax:0});
 assert.equal(result.lines[0].packages,2);assert.equal(result.subtotal,8);assert.equal(result.total,11);
});
test('missing quote unknown quantities or unknown fees cannot create fabricated totals',()=>{
 const items=basket(['600 g chicken','2 eggs']).items;
 const result=priceGroceryBasket(items,[{key:'chicken',dimension:'mass',packageQuantity:500,packagePrice:4,source:'QA quote'}]);
 assert.equal(result.knownSubtotal,8);assert.equal(result.subtotal,null);assert.equal(result.total,null);
 const quoted=priceGroceryBasket(items.slice(0,1),[{key:'chicken',dimension:'mass',packageQuantity:500,packagePrice:4,source:'QA quote'}],{delivery:null});
 assert.equal(quoted.subtotal,8);assert.equal(quoted.total,null);
});
test('checked state is independent persistent input; basket generation never checks or mutates it',()=>{
 const prefs={groceryChecked:['onion'],pantry:['200 g chicken']};const before=JSON.stringify(prefs);
 basket(['400 g chicken'],prefs.pantry);assert.equal(JSON.stringify(prefs),before);
 assert.deepEqual(JSON.parse(JSON.stringify(prefs)).groceryChecked,['onion']);
});
test('legacy explicit checked names survive new quantity identities and toggle without duplication',()=>{
 const item=basket(['2 onions']).items[0];const old=['onion','rice'];
 assert.equal(groceryIsChecked(item,old),true);
 assert.deepEqual(toggleGroceryChecked(item,old),['rice']);
 const checked=toggleGroceryChecked(item,[]);
 assert.deepEqual(checked,[item.id]);assert.equal(groceryIsChecked(item,JSON.parse(JSON.stringify(checked))),true);
 assert.deepEqual(old,['onion','rice']);
});
