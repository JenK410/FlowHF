import {readMediaProviderResult,decodeKitchenAnalysis} from "../../../../lib/media-results.mjs";
import {readMediaPayload,mediaJson,MediaInputError} from "../../../../lib/media-request.mjs";
import {requirePremium} from "../../../../lib/entitlement-server";


export async function POST(request:Request){
  const entitlement=await requirePremium(request);if(!entitlement.ok)return entitlement.response;
  const origin=request.headers.get("origin");
  const host=request.headers.get("host");
  if(origin&&host){
    try{if(new URL(origin).host!==host)return mediaJson({error:"This photo-analysis request was rejected."},403)}catch{return mediaJson({error:"This photo-analysis request was rejected."},403)}
  }
  const key=process.env.KITCHEN_VISION_API_KEY;
  if(!key)return mediaJson({error:"Kitchen photo analysis is temporarily unavailable while its secure vision service is being configured."},503);
  try{
    const images=(await readMediaPayload(request,"kitchen")).images!;
    const prompt=`Inspect every image as a separate fridge, freezer, pantry, cabinet, or countertop inventory photo. Be unusually thorough. Scan left-to-right and top-to-bottom, including door shelves, deep background, drawers, stacked packages, transparent containers, cropped edges, reflections, and items that are only partially visible. Identify food, drinks, condiments, seasonings, frozen foods, produce, proteins, grains, baking items, and packaged products. Read brands or labels only when genuinely visible. Never invent an item. Include partially obscured possibilities with low or medium confidence and partial=true so the user can confirm them. Combine obvious duplicates only in combinedItems. Return JSON only with this shape: {"photos":[{"photoIndex":1,"area":"fridge|freezer|pantry|other","items":[{"name":"","brand":"","quantity":"","location":"","confidence":"high|medium|low","partial":false,"evidence":"brief visible clue"}]}],"combinedItems":[same item shape],"reviewNotes":["areas that may need another photo"]}.`;
    const primary=process.env.KITCHEN_VISION_MODEL||"google/gemma-4-31b-it:free";
    const response=await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${key}`,"content-type":"application/json","HTTP-Referer":"https://flowhf.com","X-Title":"Flow Health & Fitness"},body:JSON.stringify({model:primary,models:["thinkingmachines/inkling-small:free","nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free","openrouter/free"].filter(model=>model!==primary),messages:[{role:"user",content:[{type:"text",text:prompt},...images.map(url=>({type:"image_url",image_url:{url,detail:"high"}}))]}],max_tokens:5000}),signal:AbortSignal.timeout(90000)});
    if(!response.ok){return mediaJson({error:response.status===429?"Kitchen photo analysis is busy right now. Please try again in about a minute.":"Kitchen photo analysis could not run. Please try again with a clear, well-lit photo."},response.status===429?503:502)}
    return mediaJson(decodeKitchenAnalysis(await readMediaProviderResult(response)));
  }catch(error){return mediaJson({error:error instanceof MediaInputError?error.message:"Photo analysis could not complete. Please retry with a smaller, clear photo."},error instanceof MediaInputError?error.status:502)}
}
