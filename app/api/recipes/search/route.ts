import { requireAccountAccess } from "../../../../lib/account-access-server";
import { filterRecipesForVerifiedState } from "../../../../lib/recipe-safety-server";

type RawMeal = Record<string, string | null>;
type YouTubeVideo = {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    publishedAt?: string;
  };
  statistics?: { viewCount?: string };
};

const apiKey = process.env.THEMEALDB_API_KEY || "1";
const base = `https://www.themealdb.com/api/json/v1/${apiKey}`;

const normalize = (meal: RawMeal) => {
  const ingredients = Array.from({ length: 20 }, (_, index) => {
    const ingredient = (meal[`strIngredient${index + 1}`] || "").trim();
    const measure = (meal[`strMeasure${index + 1}`] || "").trim();
    return ingredient ? `${measure} ${ingredient}`.trim() : "";
  }).filter(Boolean);
  const youtube = (meal.strYoutube || "").trim();
  const videoId =
    youtube.match(/(?:youtu\.be\/|v=|embed\/)([A-Za-z0-9_-]{6,})/)?.[1] || "";
  return {
    id: meal.idMeal || meal.strMeal || "",
    title: meal.strMeal || "Untitled recipe",
    category: meal.strCategory || "Recipe",
    cuisine: meal.strArea || "Global",
    image: meal.strMealThumb || "",
    videoId,
    videoUrl: youtube,
    sourceUrl: meal.strSource || youtube,
    ingredients,
    ingredientNames: Array.from({ length: 20 }, (_, index) =>
      (meal[`strIngredient${index + 1}`] || "").trim(),
    ).filter(Boolean),
    instructions: (meal.strInstructions || "")
      .split(/(?:\r?\n)+|(?<=\.)\s+(?=[A-Z0-9])/)
      .map((step) => step.trim())
      .filter(Boolean),
    tags: (meal.strTags || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
  };
};

const sectionLines = (description: string, start: RegExp, end: RegExp) => {
  const lines = description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const index = lines.findIndex((line) => start.test(line));
  if (index < 0) return [];
  const output: string[] = [];
  for (const line of lines.slice(index + 1)) {
    if (end.test(line) && output.length) break;
    const clean = line.replace(/^[•*\-–—\d.)\s]+/, "").trim();
    if (clean) output.push(clean);
  }
  return output.slice(0, 30);
};
async function creatorRecipes(query: string) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key || !query) return [];
  try {
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=moderate&maxResults=25&order=viewCount&q=${encodeURIComponent(`${query} recipe ingredients macros`)}`;
    const searchResponse = await fetch(searchUrl, {
      headers: { "x-goog-api-key": key },
      next: { revalidate: 21600 },
      signal: AbortSignal.timeout(12000),
    });
    if (!searchResponse.ok) return [];
    const searchData = (await searchResponse.json()) as {
      items?: Array<{ id?: { videoId?: string } }>;
    };
    const ids = (searchData.items || [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => !!id);
    if (!ids.length) return [];
    const detailsResponse = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${ids.join(",")}`,
      {
        headers: { "x-goog-api-key": key },
        next: { revalidate: 21600 },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!detailsResponse.ok) return [];
    const details = (await detailsResponse.json()) as {
      items?: YouTubeVideo[];
    };
    return (details.items || [])
      .map((video) => {
        const description = video.snippet?.description || "";
        const ingredients = sectionLines(
          description,
          /^(ingredients|what you need|you(?:’|'|’)ll need)\b/i,
          /^(instructions|directions|method|steps|macros|nutrition|notes?)\b/i,
        );
        const instructions = sectionLines(
          description,
          /^(instructions|directions|method|steps)\b/i,
          /^(macros|nutrition|notes?|ingredients)\b/i,
        );
        const macro = (name: string) =>
          Number(
            description.match(
              new RegExp(
                `${name}\\s*(?:per serve|per serving)?\\s*[:|-]?\\s*~?(\\d+(?:\\.\\d+)?)\\s*g?`,
                `i`,
              ),
            )?.[1] || 0,
          );
        const servings = Number(
          description.match(
            /(?:makes|serves|servings?)\s*[:|-]?\s*(\d+)/i,
          )?.[1] || 1,
        );
        return {
          id: `youtube-${video.id}`,
          title: (video.snippet?.title || "Creator recipe")
            .replace(/#\w+/g, "")
            .trim(),
          category: "Creator recipe",
          cuisine: "Creator published",
          image: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
          videoId: video.id || "",
          videoUrl: `https://www.youtube.com/watch?v=${video.id}`,
          sourceUrl: `https://www.youtube.com/watch?v=${video.id}`,
          ingredients,
          ingredientNames: ingredients.map((line) =>
            line
              .replace(
                /^\d+[\d\s¼½¾⅓⅔⅛⅜⅝⅞./-]*\s*(?:g|kg|ml|oz|lb|lbs|cups?|tbsp|tsp|teaspoons?|tablespoons?)?\s*/i,
                "",
              )
              .trim(),
          ),
          instructions,
          tags: ["creator", "video", "macro-friendly"],
          creator: video.snippet?.channelTitle || "Recipe creator",
          viewCount: Number(video.statistics?.viewCount || 0),
          publishedAt: video.snippet?.publishedAt || "",
          servings,
          calories: macro("calories?|kcal"),
          protein: macro("protein"),
          carbs: macro("carbs?|carbohydrates?"),
          fat: macro("fat"),
        };
      })
      .filter(
        (recipe) =>
          recipe.videoId &&
          recipe.ingredients.length >= 2 &&
          recipe.instructions.length >= 2 &&
          recipe.viewCount >= 10000,
      );
  } catch {
    return [];
  }
}

async function json(url: string) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 21600 },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok)
    throw new Error(`Recipe provider returned ${response.status}`);
  return response.json() as Promise<{ meals: RawMeal[] | null }>;
}

const searchStopWords = new Set([
  "recipe",
  "recipes",
  "easy",
  "healthy",
  "high",
  "protein",
  "low",
  "calorie",
  "calories",
  "meal",
  "meals",
  "with",
  "and",
  "the",
  "for",
  "using",
  "make",
]);
const cleanSearch = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const scoreMeal = (meal: RawMeal, query: string, tokens: string[]) => {
  const title = cleanSearch(meal.strMeal || ""),
    ingredients = cleanSearch(
      Array.from(
        { length: 20 },
        (_, index) => meal[`strIngredient${index + 1}`] || "",
      ).join(" "),
    ),
    details = cleanSearch(
      `${meal.strArea || ""} ${meal.strCategory || ""} ${meal.strTags || ""} ${meal.strInstructions || ""}`,
    );
  let score = 0;
  if (title === query) score += 500;
  if (title.includes(query)) score += 240;
  for (const token of tokens) {
    if (title.includes(token)) score += 70;
    if (ingredients.includes(token)) score += 35;
    if (details.includes(token)) score += 10;
  }
  return score;
};

export async function GET(request: Request) {
  const entitlement = await requireAccountAccess(request);
  if (!entitlement.ok) return entitlement.response;
  try {
    const requestUrl = new URL(request.url);
    const page = Math.max(0, Number(requestUrl.searchParams.get("page")) || 0);
    const query = requestUrl.searchParams.get("q")?.trim() || "";
    const appliancePattern =
      /\b(instant\s*pot|instapot|pressure\s*cooker|ninja\s*creami|creami|ninja\s*foodi|air\s*fryer|slow\s*cooker|crock\s*pot|rice\s*cooker|oven|stovetop|grill|smoker|sous\s*vide)\b/gi;
    const dishQuery = query
      .replace(appliancePattern, " ")
      .replace(/\s+/g, " ")
      .trim();
    const ingredientText =
      requestUrl.searchParams.get("ingredients")?.trim() || "";
    const ingredients = ingredientText
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 8);
    let fullMeals: RawMeal[] = [];
    if (query) {
      const catalogQueries = [...new Set([query, dishQuery].filter(Boolean))];
      const catalogResults = await Promise.all(
        catalogQueries.map((value) =>
          json(`${base}/search.php?s=${encodeURIComponent(value)}`).catch(
            () => ({ meals: null }),
          ),
        ),
      );
      fullMeals = catalogResults
        .flatMap((result) => result.meals || [])
        .filter(
          (meal, index, list) =>
            list.findIndex((item) => item.idMeal === meal.idMeal) === index,
        );
      const normalizedDish = cleanSearch(dishQuery || query);
      const tokens = [
        ...new Set(
          normalizedDish
            .split(" ")
            .filter((token) => token.length > 1 && !searchStopWords.has(token)),
        ),
      ].slice(0, 6);
      const tokenSearches = await Promise.all(
        tokens.map((token) =>
          json(`${base}/search.php?s=${encodeURIComponent(token)}`).catch(
            () => ({ meals: null }),
          ),
        ),
      );
      const ingredientSearches = await Promise.all(
        tokens.map((token) =>
          json(
            `${base}/filter.php?i=${encodeURIComponent(token.replace(/\s+/g, "_"))}`,
          ).catch(() => ({ meals: null })),
        ),
      );
      const ingredientIds = [
        ...new Set(
          ingredientSearches.flatMap((result) =>
            (result.meals || [])
              .map((meal) => meal.idMeal)
              .filter((id): id is string => !!id),
          ),
        ),
      ].slice(0, 36);
      const ingredientDetails = await Promise.all(
        ingredientIds.map((id) =>
          json(`${base}/lookup.php?i=${encodeURIComponent(id)}`).catch(() => ({
            meals: null,
          })),
        ),
      );
      fullMeals = [
        ...fullMeals,
        ...tokenSearches.flatMap((result) => result.meals || []),
        ...ingredientDetails.flatMap((result) => result.meals || []),
      ]
        .filter(
          (meal, index, list) =>
            list.findIndex((item) => item.idMeal === meal.idMeal) === index,
        )
        .map((meal) => ({
          meal,
          score: scoreMeal(meal, normalizedDish, tokens),
        }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.meal);
    } else if (ingredients.length) {
      const filtered = await Promise.all(
        ingredients.map((item) =>
          json(
            `${base}/filter.php?i=${encodeURIComponent(item.replace(/\s+/g, "_"))}`,
          ).catch(() => ({ meals: null })),
        ),
      );
      const allIds = [
        ...new Set(
          filtered.flatMap((result) =>
            (result.meals || [])
              .map((meal) => meal.idMeal)
              .filter((id): id is string => !!id),
          ),
        ),
      ];
      const offset = allIds.length ? (page * 48) % allIds.length : 0;
      const ids = [...allIds.slice(offset), ...allIds.slice(0, offset)].slice(
        0,
        48,
      );
      const details = await Promise.all(
        ids.map((id) =>
          json(`${base}/lookup.php?i=${encodeURIComponent(id)}`).catch(() => ({
            meals: null,
          })),
        ),
      );
      fullMeals = details.flatMap((result) => result.meals || []);
    } else {
      const letters = [
        "a",
        "b",
        "c",
        "d",
        "e",
        "f",
        "g",
        "h",
        "i",
        "j",
        "k",
        "l",
        "m",
        "n",
        "o",
        "p",
        "q",
        "r",
        "s",
        "t",
        "u",
        "v",
        "w",
        "y",
      ];
      const offset = Math.abs(page) % letters.length;
      fullMeals =
        (await json(`${base}/search.php?f=${letters[offset]}`)).meals || [];
    }
    const catalogRecipes = fullMeals
      .map(normalize)
      .filter(
        (recipe) =>
          recipe.videoId &&
          recipe.ingredients.length &&
          recipe.instructions.length,
      );
    const creatorQuery =
      requestUrl.searchParams.get("creator") === "1"
        ? query || ingredients.slice(0, 3).join(" ")
        : "";
    const creatorQueries = [
      ...new Set(
        [
          creatorQuery,
          dishQuery && dishQuery !== query
            ? `${dishQuery} ${query.match(appliancePattern)?.join(" ") || ""}`.trim()
            : "",
        ].filter(Boolean),
      ),
    ].slice(0, 2);
    const creatorMatches = (
      await Promise.all(creatorQueries.map((value) => creatorRecipes(value)))
    )
      .flat()
      .filter(
        (recipe, index, list) =>
          list.findIndex((item) => item.videoId === recipe.videoId) === index,
      );
    const normalizedQuery = cleanSearch(dishQuery || query),
      queryTokens = normalizedQuery
        .split(" ")
        .filter((token) => token.length > 1 && !searchStopWords.has(token));
    const recipes = filterRecipesForVerifiedState(
      [...creatorMatches, ...catalogRecipes]
        .filter(
          (recipe, index, list) =>
            list.findIndex((item) => item.videoId === recipe.videoId) === index,
        )
        .map((recipe) => {
          const title = cleanSearch(recipe.title);
          const matchType: "exact" | "close" | "broad" =
            !normalizedQuery || title === normalizedQuery
              ? "exact"
              : title.includes(normalizedQuery) ||
                  queryTokens.every((token) => title.includes(token))
                ? "close"
                : "broad";
          return { ...recipe, matchType };
        }),
      entitlement.state,
    ).sort(
      (a, b) =>
        ({ exact: 0, close: 1, broad: 2 })[a.matchType] -
        { exact: 0, close: 1, broad: 2 }[b.matchType],
    );
    const counts = {
      exact: recipes.filter((recipe) => recipe.matchType === "exact").length,
      close: recipes.filter((recipe) => recipe.matchType === "close").length,
      broad: recipes.filter((recipe) => recipe.matchType === "broad").length,
    };
    return Response.json({
      recipes,
      counts,
      query: query || null,
      provider: creatorMatches.length
        ? "TheMealDB + verified public creator videos"
        : "TheMealDB",
      productionKeyConfigured: !!process.env.THEMEALDB_API_KEY,
      creatorDiscoveryConfigured: !!process.env.YOUTUBE_API_KEY,
    });
  } catch (error) {
    return Response.json(
      {
        recipes: [],
        error:
          error instanceof Error
            ? error.message
            : "Recipe search is temporarily unavailable.",
      },
      { status: 502 },
    );
  }
}
