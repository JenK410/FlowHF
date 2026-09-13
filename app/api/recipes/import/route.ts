import { requireAccountAccess } from "../../../../lib/account-access-server";
import { assertRecipeForVerifiedState } from "../../../../lib/recipe-safety-server";

const allowedHosts = [
  /^(www\.)?youtube\.com$/,
  /^youtu\.be$/,
  /^(www\.)?tiktok\.com$/,
  /^(www\.)?instagram\.com$/,
  /^(www\.)?pinterest\.[a-z.]+$/,
  /^pin\.it$/,
];
const privateHost = (host: string) =>
  host === "localhost" ||
  host.endsWith(".local") ||
  /^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^\[?::1\]?$/.test(
    host,
  );
const clean = (value: unknown) =>
  typeof value === "string"
    ? value
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    : "";
const list = (value: unknown) =>
  Array.isArray(value)
    ? value.map(clean).filter(Boolean)
    : clean(value)
      ? [clean(value)]
      : [];
const findRecipe = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== "object") return null;
  const object = value as Record<string, unknown>;
  const type = object["@type"];
  if (type === "Recipe" || (Array.isArray(type) && type.includes("Recipe")))
    return object;
  for (const child of Object.values(object)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        const found = findRecipe(item);
        if (found) return found;
      }
    } else {
      const found = findRecipe(child);
      if (found) return found;
    }
  }
  return null;
};
export async function POST(request: Request) {
  const entitlement = await requireAccountAccess(request);
  if (!entitlement.ok) return entitlement.response;
  try {
    const { url: raw } = (await request.json()) as { url?: string };
    const url = new URL(raw || "");
    if (url.protocol !== "https:") throw new Error("Use a secure https link.");
    if (
      privateHost(url.hostname) ||
      (!allowedHosts.some((pattern) => pattern.test(url.hostname)) &&
        !/^[a-z0-9.-]+$/i.test(url.hostname))
    )
      throw new Error("That recipe host is not supported.");
    let title = "",
      creator = "",
      image = "";
    if (/youtube\.com$|youtu\.be$/.test(url.hostname)) {
      const response = await fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (response.ok) {
        const data = (await response.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        title = clean(data.title);
        creator = clean(data.author_name);
        image = clean(data.thumbnail_url);
      }
    } else if (/tiktok\.com$/.test(url.hostname)) {
      const response = await fetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(url.href)}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (response.ok) {
        const data = (await response.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        title = clean(data.title);
        creator = clean(data.author_name);
        image = clean(data.thumbnail_url);
      }
    }
    let recipe: Record<string, unknown> | null = null;
    if (!title || !creator) {
      const response = await fetch(url.href, {
        headers: {
          "user-agent": "FlowHF Recipe Importer/1.0",
          accept: "text/html",
        },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const html = (await response.text()).slice(0, 1500000);
        for (const match of html.matchAll(
          /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
        )) {
          try {
            recipe = findRecipe(JSON.parse(match[1]));
            if (recipe) break;
          } catch {}
        }
      }
    }
    if (recipe) {
      const author = recipe.author;
      creator =
        clean(
          typeof author === "object" && author
            ? (author as Record<string, unknown>).name
            : author,
        ) || creator;
      title = clean(recipe.name) || title;
      const instructions = Array.isArray(recipe.recipeInstructions)
        ? recipe.recipeInstructions
            .map((step) =>
              typeof step === "object" && step
                ? clean((step as Record<string, unknown>).text)
                : clean(step),
            )
            .filter(Boolean)
        : list(recipe.recipeInstructions);
      const images = list(recipe.image);
      const safety = assertRecipeForVerifiedState(
        { ingredients: list(recipe.recipeIngredient), instructions },
        entitlement.state,
      );
      if (safety)
        return Response.json(
          {
            error:
              "That recipe conflicts with a saved allergy, dietary rule, religious rule, or absolute refusal.",
            violations: safety.violations,
          },
          { status: 422, headers: { "cache-control": "private, no-store" } },
        );
      return Response.json(
        {
          draft: {
            title,
            creator,
            image: images[0] || image,
            sourceUrl: url.href,
            ingredients: list(recipe.recipeIngredient),
            instructions,
            servings: Number(clean(recipe.recipeYield).match(/\d+/)?.[0] || 1),
            prepTime: clean(recipe.prepTime),
            cookTime: clean(recipe.cookTime),
            uncertain:
              !title ||
              !creator ||
              !list(recipe.recipeIngredient).length ||
              !instructions.length,
          },
          notice:
            "Review and confirm every extracted quantity, instruction, allergen, and serving before saving. FlowHF preserves the source and does not download the creator’s video.",
        },
        { headers: { "cache-control": "private, no-store" } },
      );
    }
    return Response.json({
      draft: {
        title: title || "Imported recipe",
        creator: creator || "Creator not available",
        image,
        sourceUrl: url.href,
        ingredients: [],
        instructions: [],
        servings: 1,
        uncertain: true,
      },
      notice:
        "The platform did not expose a complete recipe. Attribution and the source link were preserved; enter the missing ingredients and instructions manually before saving.",
    });
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Recipe import failed.",
      },
      { status: 400 },
    );
  }
}
