import {readMediaProviderResult,decodeMealAnalysis} from "../../../../lib/media-results.mjs";
import {readMediaPayload,mediaJson,MediaInputError} from "../../../../lib/media-request.mjs";
import {requirePremium} from "../../../../lib/entitlement-server";


export async function POST(request:Request){
  const entitlement=await requirePremium(request);if(!entitlement.ok)return entitlement.response;
  const origin=request.headers.get("origin");
  const host=request.headers.get("host");
  if(origin&&host){try{if(new URL(origin).host!==host)return mediaJson({error:"This meal scan was rejected."},403)}catch{return mediaJson({error:"This meal scan was rejected."},403)}}
  const key=process.env.KITCHEN_VISION_API_KEY;
  if(!key)return mediaJson({error:"Meal scanning is temporarily unavailable."},503);
  try{
    const body=await readMediaPayload(request,"meal");
    const prompt=`Analyze this plated meal photo. Identify the most likely dish and every visible component, estimate portions conservatively, and estimate nutrition per whole photographed plate. Never claim certainty from a photo. Return JSON only: {"name":"","ingredients":"one estimated ingredient and portion per line","servings":1,"calories":0,"protein":0,"carbs":0,"fat":0,"confidence":"high|medium|low","notes":"brief uncertainty and what the user should correct"}. Calories and macros must be internally plausible. The user will review and edit every value.`;
    const primary=process.env.KITCHEN_VISION_MODEL||"google/gemma-4-31b-it:free";
    const response=await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${key}`,"content-type":"application/json","HTTP-Referer":"https://flowhf.com","X-Title":"Flow Health & Fitness"},body:JSON.stringify({model:primary,models:["thinkingmachines/inkling-small:free","openrouter/free"].filter(model=>model!==primary),messages:[{role:"user",content:[{type:"text",text:prompt},{type:"image_url",image_url:{url:body.image,detail:"high"}}]}],max_tokens:1200}),signal:AbortSignal.timeout(90000)});
    if(!response.ok)return mediaJson({error:response.status===429?"Meal scanning is busy. Try again in a minute.":"The meal photo could not be analyzed."},response.status===429?503:502);
    return mediaJson({meal:decodeMealAnalysis(await readMediaProviderResult(response))});
  }catch(error){return mediaJson({error:error instanceof MediaInputError?error.message:"Photo analysis could not complete. Please retry with a smaller, clear photo."},error instanceof MediaInputError?error.status:502)}
}
