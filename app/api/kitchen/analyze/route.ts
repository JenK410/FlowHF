type Detection={name:string;brand?:string;quantity?:string;location?:string;confidence:"high"|"medium"|"low";partial:boolean;evidence?:string};

const extractOutputText=(response:{output_text?:string;output?:Array<{content?:Array<{type?:string;text?:string}>}>})=>response.output_text||response.output?.flatMap(item=>item.content||[]).filter(item=>item.type==="output_text").map(item=>item.text||"").join("")||"";

export async function POST(request:Request){
  const origin=request.headers.get("origin");
  const host=request.headers.get("host");
  if(origin&&host){
    try{if(new URL(origin).host!==host)return Response.json({error:"This photo-analysis request was rejected."},{status:403})}catch{return Response.json({error:"This photo-analysis request was rejected."},{status:403})}
  }
  const key=process.env.OPENAI_API_KEY;
  if(!key)return Response.json({error:"Kitchen photo analysis is not configured yet. Add the server-side OpenAI API key to enable it."},{status:503});
  try{
    const body=await request.json() as {images?:string[]};
    const images=(body.images||[]).filter(image=>/^data:image\/(?:jpeg|png|webp);base64,/i.test(image)).slice(0,8);
    if(!images.length)return Response.json({error:"Add at least one supported kitchen photo."},{status:400});
    const prompt=`Inspect every image as a separate fridge, freezer, pantry, cabinet, or countertop inventory photo. Be unusually thorough. Scan left-to-right and top-to-bottom, including door shelves, deep background, drawers, stacked packages, transparent containers, cropped edges, reflections, and items that are only partially visible. Identify food, drinks, condiments, seasonings, frozen foods, produce, proteins, grains, baking items, and packaged products. Read brands or labels only when genuinely visible. Never invent an item. Include partially obscured possibilities with low or medium confidence and partial=true so the user can confirm them. Combine obvious duplicates only in combinedItems. Return JSON only with this shape: {"photos":[{"photoIndex":1,"area":"fridge|freezer|pantry|other","items":[{"name":"","brand":"","quantity":"","location":"","confidence":"high|medium|low","partial":false,"evidence":"brief visible clue"}]}],"combinedItems":[same item shape],"reviewNotes":["areas that may need another photo"]}.`;
    const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:`Bearer ${key}`,"content-type":"application/json"},body:JSON.stringify({model:process.env.OPENAI_VISION_MODEL||"gpt-5.4-mini",store:false,input:[{role:"user",content:[{type:"input_text",text:prompt},...images.map(image_url=>({type:"input_image",image_url,detail:"high"}))]}],text:{format:{type:"json_object"}},max_output_tokens:5000}),signal:AbortSignal.timeout(90000)});
    if(!response.ok){const detail=await response.text();return Response.json({error:`Kitchen analysis could not run (${response.status}).`,detail:detail.slice(0,300)},{status:502})}
    const raw=await response.json() as {output_text?:string;output?:Array<{content?:Array<{type?:string;text?:string}>}>};
    const text=extractOutputText(raw).replace(/^```json\s*|\s*```$/g,"").trim();
    const result=JSON.parse(text) as {photos?:unknown[];combinedItems?:Detection[];reviewNotes?:string[]};
    return Response.json({photos:result.photos||[],combinedItems:(result.combinedItems||[]).slice(0,150),reviewNotes:result.reviewNotes||[]});
  }catch(error){return Response.json({error:error instanceof Error?error.message:"Kitchen photo analysis failed."},{status:500})}
}
