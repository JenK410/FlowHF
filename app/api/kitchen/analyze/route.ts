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
    const prompt=`Inspect every image as a separate fridge, freezer, pantry, cabinet, or countertop inventory photo. Perform THREE passes on every photo before answering: (1) a left-to-right, top-to-bottom object inventory; (2) an OCR pass for every readable full or partial label; (3) a context pass for cropped edges, door shelves, deep background, drawers, stacked packages, transparent containers, freezer bags, reflections, and partially hidden items. Identify food, drinks, condiments, seasonings, frozen foods, produce, proteins, grains, baking items, and packaged products. Preserve exact visible label fragments in visibleText, including incomplete words. Read a brand only when genuinely visible. If an item is recognizable but its exact variety or brand is not, use the honest generic food name, set partial=true, and use medium or low confidence. If only a fragment or package shape is visible and the food cannot be resolved, include a review item such as "Unidentified frozen package" instead of inventing it. Never infer an item solely from color, a neighboring product, or what usually belongs in that location. Report separate packages individually in photos; combine only genuinely identical items in combinedItems and describe the visible count in quantity. Evidence must say what is actually visible and location must be specific enough to help the user find it. Add a photo-specific review note for every blocked, blurry, reflective, cropped, or unopened area that may hide more items. Return JSON only with this shape: {"photos":[{"photoIndex":1,"area":"fridge|freezer|pantry|other","items":[{"name":"","brand":"","quantity":"","location":"","confidence":"high|medium|low","partial":false,"visibleText":"exact full or partial text seen","evidence":"brief visible clue"}]}],"combinedItems":[same item shape],"reviewNotes":["Photo 1: area that needs a closer photo"]}.`;
    const primary=process.env.KITCHEN_VISION_MODEL||"google/gemma-4-31b-it:free";
    const response=await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${key}`,"content-type":"application/json","HTTP-Referer":"https://flowhf.com","X-Title":"Flow Health & Fitness"},body:JSON.stringify({model:primary,models:["thinkingmachines/inkling-small:free","nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free","openrouter/free"].filter(model=>model!==primary),messages:[{role:"user",content:[{type:"text",text:prompt},...images.map(url=>({type:"image_url",image_url:{url,detail:"high"}}))]}],max_tokens:5000}),signal:AbortSignal.timeout(90000)});
    if(!response.ok){return mediaJson({error:response.status===429?"Kitchen photo analysis is busy right now. Please try again in about a minute.":"Kitchen photo analysis could not run. Please try again with a clear, well-lit photo."},response.status===429?503:502)}
    return mediaJson(decodeKitchenAnalysis(await readMediaProviderResult(response)));
  }catch(error){return mediaJson({error:error instanceof MediaInputError?error.message:"Photo analysis could not complete. Please retry with a smaller, clear photo."},error instanceof MediaInputError?error.status:502)}
}
