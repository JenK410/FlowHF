import {AdmissionError,qualifiedJson} from './request-admission.mjs';
const automaticHosts=new Set(['youtube.com','www.youtube.com','youtu.be','tiktok.com','www.tiktok.com','instagram.com','www.instagram.com','pinterest.com','www.pinterest.com','pin.it']);
export const privateHost=host=>host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||host.endsWith('.test')||host.endsWith('.invalid')||!host.includes('.')||/^\d+(?:\.\d+){3}$/.test(host)||host.includes(':')||host.includes('[')||host.endsWith('.');
export function recipeImportUrl(raw){
 if(typeof raw!=='string'||!raw.trim()||raw.length>2048)throw new AdmissionError('Enter a recipe link shorter than 2048 characters.');
 let url;try{url=new URL(raw);}catch{throw new AdmissionError('Enter a valid recipe link.');}
 if(url.protocol!=='https:'||url.username||url.password||url.port||privateHost(url.hostname)||!/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname))throw new AdmissionError('Use a public HTTPS recipe link without credentials, custom ports or internal addresses.');
 url.hash='';return{url,automatic:automaticHosts.has(url.hostname),youtube:['youtube.com','www.youtube.com','youtu.be'].includes(url.hostname),tiktok:['tiktok.com','www.tiktok.com'].includes(url.hostname)};
}
export function importedRecipeFromJson(text){
 const root=qualifiedJson(text);let count=0;
 function find(value,depth=0){if(++count>10000||depth>16)throw new AdmissionError('Recipe content is too complex.');if(!value||typeof value!=='object')return null;const type=value['@type'];if(type==='Recipe'||(Array.isArray(type)&&type.includes('Recipe')))return value;for(const child of Object.values(value)){if(Array.isArray(child)){for(const item of child){const found=find(item,depth+1);if(found)return found;}}else{const found=find(child,depth+1);if(found)return found;}}return null;}
 return find(root);
}
export function manualImportDraft(sourceUrl,notice){return{draft:{title:'Imported recipe',creator:'Creator not available',image:'',sourceUrl,ingredients:[],instructions:[],servings:null,uncertain:true},notice};}
