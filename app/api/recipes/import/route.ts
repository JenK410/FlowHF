import {readBoundedText,qualifiedJson,AdmissionError} from "../../../../lib/request-admission.mjs";
import {recipeImportUrl,privateHost,importedRecipeFromJson,manualImportDraft} from "../../../../lib/recipe-import-policy.mjs";
import { requirePremium } from "../../../../lib/entitlement-server";
import { assertRecipeForVerifiedState } from "../../../../lib/recipe-safety-server";
import { recipeSafetyInput } from "../../../../lib/recipe-restrictions.mjs";
import { schemaRecipeMetadata, recipeInstructions } from "../../../../lib/recipe-metadata.mjs";
export const dynamic = "force-dynamic";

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
export async function POST(request: Request) {
  const entitlement = await requirePremium(request);
  if (!entitlement.ok) return entitlement.response;
  try {
    const input=qualifiedJson(await readBoundedText(request,4096)) as {url?:unknown};
    const {url,automatic,youtube,tiktok}=recipeImportUrl(input?.url);
    // Never fetch arbitrary domains: Worker egress offers no app-configured DNS pinning here.
    if(privateHost(url.hostname))throw new AdmissionError("That recipe host is not supported.");
    if(!automatic)return Response.json(manualImportDraft(url.href,"Automatic retrieval is not supported for this host. The original link is preserved; enter and confirm the complete recipe manually."),{headers:{"cache-control":"private, no-store"}});
    let title = "",
      creator = "",
      image = "";
    if (youtube) {
      const response = await fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`,
        { signal: AbortSignal.timeout(8000), redirect: "error" },
      );
      if (response.ok) {
        const data = qualifiedJson(await readBoundedText(response,128*1024,8000)) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        title = clean(data.title);
        creator = clean(data.author_name);
        image = clean(data.thumbnail_url);
      }
    } else if (tiktok) {
      const response = await fetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(url.href)}`,
        { signal: AbortSignal.timeout(8000), redirect: "error" },
      );
      if (response.ok) {
        const data = qualifiedJson(await readBoundedText(response,128*1024,8000)) as {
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
        const html = await readBoundedText(response,1500000,10000);
        for (const match of html.matchAll(
          /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
        )) {
          try {
            recipe = importedRecipeFromJson(match[1]);
            if (recipe) break;
          } catch(error) { if(error instanceof AdmissionError)throw error; }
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
      const instructions = recipeInstructions(recipe.recipeInstructions);
      const metadata = schemaRecipeMetadata(recipe);
      const images = list(recipe.image);
      const safety = assertRecipeForVerifiedState(
        { ...recipe, ingredients: list(recipe.recipeIngredient), instructions },
        entitlement.state,
      );
      if (safety)
        return Response.json(
          {
            error:
              safety.notices.join(" ") || "That recipe conflicts with a saved allergy, dietary rule, religious rule, or absolute refusal.",
            violations: safety.violations,
            reviewNotices: safety.notices,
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
            ...Object.fromEntries(["sauces", "marinades", "seasonings", "garnishes", "toppings", "optional", "substitutions", "groceryItems"]
              .filter((key) => recipe[key] !== undefined).map((key) => [key, recipeSafetyInput({ [key]: recipe[key] }).ingredients.map(clean).filter(Boolean)])),
            ...metadata,
            prepMinutesKnown: metadata.prepMinutes !== null,
            cookMinutesKnown: metadata.cookMinutes !== null,
            prepTime: clean(recipe.prepTime),
            cookTime: clean(recipe.cookTime),
            uncertain:
              !title ||
              !creator ||
              !list(recipe.recipeIngredient).length ||
              !instructions.length || metadata.servings === null,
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
        servings: null,
        uncertain: true,
      },
      notice:
        "The platform did not expose a complete recipe. Attribution and the source link were preserved; enter the missing ingredients and instructions manually before saving.",
    }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    return Response.json(
      {
        error: error instanceof AdmissionError ? error.message : "Recipe retrieval could not complete. Retry or enter the recipe manually.",
      },
      { status: error instanceof AdmissionError ? error.status : 502, headers: { "cache-control": "private, no-store" } },
    );
  }
}
