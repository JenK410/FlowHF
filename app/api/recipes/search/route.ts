import { requirePremium } from "../../../../lib/entitlement-server";
import { filterRecipesForVerifiedState } from "../../../../lib/recipe-safety-server";
import { creatorDescriptionMetadata } from "../../../../lib/recipe-metadata.mjs";
import { recipeQueryTokens, recipeSearchMatch, providerSearchStatus } from "../../../../lib/recipe-search.mjs";
import { providerCategoryPeriods } from "../../../../lib/meal-periods.mjs";
export const dynamic = "force-dynamic";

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
    ...providerCategoryPeriods(meal.strCategory),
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
async function creatorRecipes(query: string, onSuccess: () => void, onFailure: () => void) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key || !query) return [];
  try {
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=moderate&maxResults=25&order=viewCount&q=${encodeURIComponent(`${query} recipe ingredients macros`)}`;
    const searchResponse = await fetch(searchUrl, {
      headers: { "x-goog-api-key": key },
      next: { revalidate: 21600 },
      signal: AbortSignal.timeout(12000),
    });
    if (!searchResponse.ok) throw new Error('Creator discovery unavailable');
    const searchData = (await searchResponse.json()) as {
      items?: Array<{ id?: { videoId?: string } }>;
    };
    onSuccess();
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
    if (!detailsResponse.ok) throw new Error('Creator details unavailable');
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
        const metadata = creatorDescriptionMetadata(description);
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
          ...metadata,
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
    onFailure();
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
  const entitlement = await requirePremium(request);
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
    if (requestUrl.searchParams.has("q") && !recipeQueryTokens(dishQuery).length) {
      return Response.json({ error: "Enter a dish or ingredient to search for." }, { status: 400, headers: { "cache-control": "private, no-store" } });
    }
    let providerSuccesses = 0, providerFailures = 0;
    const providerJson = async (url: string) => {
      try { const result = await json(url); providerSuccesses++; return result; }
      catch (error) { providerFailures++; throw error; }
    };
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
          providerJson(`${base}/search.php?s=${encodeURIComponent(value)}`).catch(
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
          providerJson(`${base}/search.php?s=${encodeURIComponent(token)}`).catch(
            () => ({ meals: null }),
          ),
        ),
      );
      const ingredientSearches = await Promise.all(
        tokens.map((token) =>
          providerJson(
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
      ].slice(0, 72);
      const ingredientDetails = await Promise.all(
        ingredientIds.map((id) =>
          providerJson(`${base}/lookup.php?i=${encodeURIComponent(id)}`).catch(() => ({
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
          providerJson(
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
          providerJson(`${base}/lookup.php?i=${encodeURIComponent(id)}`).catch(() => ({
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
        (await providerJson(`${base}/search.php?f=${letters[offset]}`)).meals || [];
    }
    const catalogRecipes = fullMeals
      .map(normalize)
      .filter(
        (recipe) =>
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
      await Promise.all(creatorQueries.map((value) => creatorRecipes(value, () => { providerSuccesses++; }, () => { providerFailures++; })))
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
    const allSafeRecipes = filterRecipesForVerifiedState(
      [...creatorMatches, ...catalogRecipes]
        .filter(
          (recipe, index, list) =>
            list.findIndex((item) => item.id === recipe.id) === index,
        )
        .map((recipe) => {
          const matchType: "exact" | "close" | "broad" = recipeSearchMatch(recipe.title, normalizedQuery);
          return { ...recipe, matchType };
        }),
      entitlement.state,
    ).sort(
      (a, b) =>
        ({ exact: 0, close: 1, broad: 2 })[a.matchType] -
        { exact: 0, close: 1, broad: 2 }[b.matchType],
    );
    const pageSize = 24;
    // Ingredient and browse discovery already rotate their provider window by
    // page above. Text search needs local pagination over its ranked pool.
    const start = query ? page * pageSize : 0;
    const recipes = allSafeRecipes.slice(start, start + pageSize);
    const counts = {
      exact: allSafeRecipes.filter((recipe) => recipe.matchType === "exact").length,
      close: allSafeRecipes.filter((recipe) => recipe.matchType === "close").length,
      broad: allSafeRecipes.filter((recipe) => recipe.matchType === "broad").length,
    };
    const searchStatus = providerSearchStatus(providerSuccesses, providerFailures);
    return Response.json({
      recipes,
      searchStatus,
      warning: searchStatus === "partial" ? "Some recipe sources could not be reached. These results may be incomplete; retry to search again." : null,
      counts,
      page,
      pageSize,
      hasMore: query
        ? start + recipes.length < allSafeRecipes.length
        : recipes.length > 0,
      totalCompatible: allSafeRecipes.length,
      query: query || null,
      provider: creatorMatches.length
        ? "TheMealDB + public creator descriptions (not independently verified)"
        : "TheMealDB",
      productionKeyConfigured: !!process.env.THEMEALDB_API_KEY,
      creatorDiscoveryConfigured: !!process.env.YOUTUBE_API_KEY,
    }, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json(
      {
        recipes: [],
        error: "Recipe search is temporarily unavailable. Please retry.",
      },
      { status: 502, headers: { "cache-control": "private, no-store" } },
    );
  }
}
