export class AdmissionError extends Error {
 constructor(message,status=400){super(message);this.status=status;}
}
export async function readBoundedText(source,maximum,timeoutMs=10000){
 const declared=source.headers.get('content-length');
 if(declared&&(!/^\d+$/.test(declared)||Number(declared)>maximum))throw new AdmissionError('This request is too large. Nothing was changed.',413);
 if(!source.body)return '';
 const reader=source.body.getReader();let timer,abort;const chunks=[];let size=0;
 const deadline=new Promise((resolve,reject)=>{abort=()=>{reject(new AdmissionError('This request was interrupted. Please retry.',408));void reader.cancel().catch(()=>{});};timer=setTimeout(abort,timeoutMs);source.signal?.addEventListener('abort',abort,{once:true});if(source.signal?.aborted)abort();});
 try{
  while(true){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;size+=value.byteLength;if(size>maximum){void reader.cancel().catch(()=>{});throw new AdmissionError('This request is too large. Nothing was changed.',413);}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new AdmissionError('Use valid UTF-8 content.');}
 }finally{clearTimeout(timer);source.signal?.removeEventListener('abort',abort);reader.releaseLock();}
}
export function qualifiedJson(text,maximumDepth=16){
 let value;try{value=JSON.parse(text);}catch{throw new AdmissionError('Use valid JSON content.');}
 let nodes=0;function visit(item,depth){if(++nodes>10000||depth>maximumDepth)throw new AdmissionError('This content is too complex.');if(typeof item==='number'&&!Number.isFinite(item))throw new AdmissionError('Use finite numeric values.');if(typeof item==='string'&&item.length>100000)throw new AdmissionError('This text is too large.',413);if(!item||typeof item!=='object')return;if(Array.isArray(item)&&item.length>1000)throw new AdmissionError('This list is too large.',413);for(const [key,child]of Object.entries(item)){if(['__proto__','constructor','prototype'].includes(key))throw new AdmissionError('Unsupported content field.');visit(child,depth+1);}}
 visit(value,0);return value;
}
