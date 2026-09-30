export class MediaResultError extends Error { constructor(){super('The analysis service returned an invalid result. Please retry.');} }
const unsafe=new Set(['__proto__','constructor','prototype']);
export function safeMediaTree(value,depth=0){
 if(depth>16)throw new MediaResultError();
 if(value===null||typeof value==='boolean'||typeof value==='string')return;
 if(typeof value==='number'){if(!Number.isFinite(value))throw new MediaResultError();return;}
 if(!value||typeof value!=='object'||(!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value))))throw new MediaResultError();
 for(const [key,child]of Object.entries(value)){if(unsafe.has(key))throw new MediaResultError();safeMediaTree(child,depth+1);}
}
function object(value){if(!value||typeof value!=='object'||Array.isArray(value))throw new MediaResultError();return value;}
function text(value,max,required=false){if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw new MediaResultError();return value.trim();}
function list(value,max){if(!Array.isArray(value)||value.length>max)throw new MediaResultError();return value;}
function number(value,min,max){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw new MediaResultError();return value;}
function confidence(value){if(!['high','medium','low'].includes(value))throw new MediaResultError();return value;}
export async function readMediaProviderResult(response){
 const reader=response.body?.getReader();if(!reader)throw new MediaResultError();
 let length=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>128*1024){await reader.cancel();throw new MediaResultError();}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{
  const envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));safeMediaTree(envelope);
  const content=text(object(list(object(envelope).choices,4)[0]).message?.content,64*1024,true).replace(/^```(?:json)?\s*|\s*```$/g,'').trim();
  const result=JSON.parse(content);safeMediaTree(result);return object(result);
 }catch{throw new MediaResultError();}
}
export function decodeMealAnalysis(value){
 safeMediaTree(value);const r=object(value);
 const calories=number(r.calories,0,10000),protein=number(r.protein,0,1000),carbs=number(r.carbs,0,1000),fat=number(r.fat,0,1000);
 const macroCalories=4*protein+4*carbs+9*fat;
 if(Math.abs(calories-macroCalories)>Math.max(100,calories*.3))throw new MediaResultError();
 return {name:text(r.name,200,true),ingredients:text(r.ingredients,4000,true),servings:number(r.servings,.1,100),calories,protein,carbs,fat,confidence:confidence(r.confidence),notes:r.notes===undefined?'Review every estimated portion and macro before saving.':text(r.notes,2000)};
}
function detection(value){const r=object(value);if(typeof r.partial!=='boolean')throw new MediaResultError();const result={name:text(r.name,200,true),confidence:confidence(r.confidence),partial:r.partial};for(const [key,max]of [['brand',100],['quantity',100],['location',200],['visibleText',300],['evidence',400]])if(r[key]!==undefined)result[key]=text(r[key],max);return result;}
export function decodeKitchenAnalysis(value){
 safeMediaTree(value);const r=object(value);
 const photos=list(r.photos??[],8).map(value=>{const photo=object(value);const index=number(photo.photoIndex,1,8);if(!Number.isInteger(index)||!['fridge','freezer','pantry','other'].includes(photo.area))throw new MediaResultError();return{photoIndex:index,area:photo.area,items:list(photo.items,150).map(detection)};});
 if(new Set(photos.map(p=>p.photoIndex)).size!==photos.length)throw new MediaResultError();
 const combined=r.combinedItems===undefined?photos.flatMap(p=>p.items):list(r.combinedItems,150).map(detection);
 if(combined.length>150)throw new MediaResultError();
 const seen=new Set();const combinedItems=combined.filter(item=>{const key=JSON.stringify(item);if(seen.has(key))return false;seen.add(key);return true;});
 return{photos,combinedItems,reviewNotes:list(r.reviewNotes??[],20).map(note=>text(note,500))};
}
