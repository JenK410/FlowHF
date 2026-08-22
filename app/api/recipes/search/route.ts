type RawMeal=Record<string,string|null>;

const apiKey=process.env.THEMEALDB_API_KEY||"1";
const base=`https://www.themealdb.com/api/json/v1/${apiKey}`;

const normalize=(meal:RawMeal)=>{
  const ingredients=Array.from({length:20},(_,index)=>{
    const ingredient=(meal[`strIngredient${index+1}`]||"").trim();
    const measure=(meal[`strMeasure${index+1}`]||"").trim();
    return ingredient?`${measure} ${ingredient}`.trim():"";
  }).filter(Boolean);
  const youtube=(meal.strYoutube||"").trim();
  const videoId=youtube.match(/(?:youtu\.be\/|v=|embed\/)([A-Za-z0-9_-]{6,})/)?.[1]||"";
  return {
    id:meal.idMeal||meal.strMeal||"",
    title:meal.strMeal||"Untitled recipe",
    category:meal.strCategory||"Recipe",
    cuisine:meal.strArea||"Global",
    image:meal.strMealThumb||"",
    videoId,
    videoUrl:youtube,
    sourceUrl:meal.strSource||youtube,
    ingredients,
    ingredientNames:Array.from({length:20},(_,index)=>(meal[`strIngredient${index+1}`]||"").trim()).filter(Boolean),
    instructions:(meal.strInstructions||"").split(/(?:\r?\n)+|(?<=\.)\s+(?=[A-Z0-9])/).map(step=>step.trim()).filter(Boolean),
    tags:(meal.strTags||"").split(",").map(tag=>tag.trim()).filter(Boolean),
  };
};

async function json(url:string){
  const response=await fetch(url,{headers:{Accept:"application/json"},next:{revalidate:21600},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error(`Recipe provider returned ${response.status}`);
  return response.json() as Promise<{meals:RawMeal[]|null}>;
}

export async function GET(request:Request){
  try{
    const requestUrl=new URL(request.url);
    const page=Math.max(0,Number(requestUrl.searchParams.get("page"))||0);
    const query=requestUrl.searchParams.get("q")?.trim()||"";
    const ingredientText=requestUrl.searchParams.get("ingredients")?.trim()||"";
    const ingredients=ingredientText.split(",").map(item=>item.trim()).filter(Boolean).slice(0,8);
    let fullMeals:RawMeal[]=[];
    if(query){
      fullMeals=(await json(`${base}/search.php?s=${encodeURIComponent(query)}`)).meals||[];
    }else if(ingredients.length){
      const filtered=await Promise.all(ingredients.map(item=>json(`${base}/filter.php?i=${encodeURIComponent(item.replace(/\s+/g,"_"))}`).catch(()=>({meals:null}))));
      const allIds=[...new Set(filtered.flatMap(result=>(result.meals||[]).map(meal=>meal.idMeal).filter((id):id is string=>!!id)))];
      const offset=allIds.length?(page*48)%allIds.length:0;
      const ids=[...allIds.slice(offset),...allIds.slice(0,offset)].slice(0,48);
      const details=await Promise.all(ids.map(id=>json(`${base}/lookup.php?i=${encodeURIComponent(id)}`).catch(()=>({meals:null}))));
      fullMeals=details.flatMap(result=>result.meals||[]);
    }else{
      const letters=["a","b","c","d","e","f","g","h","i","j","k","l","m","n","o","p","q","r","s","t","u","v","w","y"];
      const offset=Math.abs(page)%letters.length;
      fullMeals=(await json(`${base}/search.php?f=${letters[offset]}`)).meals||[];
    }
    const recipes=fullMeals.map(normalize).filter(recipe=>recipe.videoId&&recipe.ingredients.length&&recipe.instructions.length);
    return Response.json({recipes,provider:"TheMealDB",productionKeyConfigured:!!process.env.THEMEALDB_API_KEY});
  }catch(error){
    return Response.json({recipes:[],error:error instanceof Error?error.message:"Recipe search is temporarily unavailable."},{status:502});
  }
}
