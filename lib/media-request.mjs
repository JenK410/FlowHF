import {safeMediaTree} from './media-results.mjs';
export const MEDIA_HEADERS={'cache-control':'private, no-store'};
export class MediaInputError extends Error { constructor(message,status=400){super(message);this.status=status;} }
export function mediaJson(value,status=200){return Response.json(value,{status,headers:MEDIA_HEADERS});}
export async function readMediaPayload(request,kind){
 const maximum=kind==='kitchen'?12*1024*1024:2*1024*1024;
 const declared=request.headers.get('content-length');
 if(declared && (!/^\d+$/.test(declared)||Number(declared)>maximum)) throw new MediaInputError('Photos are too large. Choose smaller photos.',413);
 const reader=request.body?.getReader();let length=0;const chunks=[];
 if(!reader) throw new MediaInputError('Add supported photos.');
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>maximum){await reader.cancel();throw new MediaInputError('Photos are too large. Choose smaller photos.',413);}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new MediaInputError('Use a valid photo request.');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw new MediaInputError('Use a valid photo request.');
 try{safeMediaTree(body);}catch{throw new MediaInputError('Use a valid photo request.');}
 const images=kind==='kitchen'?body.images:[body.image];
 if(!Array.isArray(images)||!images.length||images.length>(kind==='kitchen'?8:1))throw new MediaInputError('Add one to eight kitchen photos or one meal photo.');
 for(const image of images){
  if(typeof image!=='string'||image.length>2*1024*1024)throw new MediaInputError('Each photo must be smaller than 2 MB.',typeof image==='string'?413:400);
  const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if(!match||match[2].length%4!==0)throw new MediaInputError('Use JPEG, PNG or WebP photos.');
  const data=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
  const signature=match[1]==='jpeg'?data[0]===255&&data[1]===216&&data[2]===255:match[1]==='png'?[137,80,78,71,13,10,26,10].every((v,i)=>data[i]===v):String.fromCharCode(...data.slice(0,4))==='RIFF'&&String.fromCharCode(...data.slice(8,12))==='WEBP';
  if(!signature)throw new MediaInputError('The photo content does not match its file type.');
 }
 return kind==='kitchen'?{images}:{image:images[0]};
}
