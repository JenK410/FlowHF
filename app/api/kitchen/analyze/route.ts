import { requireAccountAccess } from "../../../../lib/account-access-server";

type Detection = {
  name: string;
  brand?: string;
  quantity?: string;
  location?: string;
  confidence: "high" | "medium" | "low";
  partial: boolean;
  evidence?: string;
};

const extractOutputText = (response: {
  choices?: Array<{ message?: { content?: string } }>;
}) => response.choices?.[0]?.message?.content || "";

export async function POST(request: Request) {
  const entitlement = await requireAccountAccess(request);
  if (!entitlement.ok) return entitlement.response;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host)
        return Response.json(
          { error: "This photo-analysis request was rejected." },
          { status: 403 },
        );
    } catch {
      return Response.json(
        { error: "This photo-analysis request was rejected." },
        { status: 403 },
      );
    }
  }
  const key = process.env.KITCHEN_VISION_API_KEY;
  if (!key)
    return Response.json(
      {
        error:
          "Kitchen photo analysis is temporarily unavailable while its secure vision service is being configured.",
      },
      { status: 503 },
    );
  try {
    const body = (await request.json()) as { images?: string[] };
    const images = (body.images || [])
      .filter((image) => /^data:image\/(?:jpeg|png|webp);base64,/i.test(image))
      .slice(0, 8);
    if (!images.length)
      return Response.json(
        { error: "Add at least one supported kitchen photo." },
        { status: 400 },
      );
    const prompt = `Inspect every image as a separate fridge, freezer, pantry, cabinet, or countertop inventory photo. Be unusually thorough. Scan left-to-right and top-to-bottom, including door shelves, deep background, drawers, stacked packages, transparent containers, cropped edges, reflections, and items that are only partially visible. Identify food, drinks, condiments, seasonings, frozen foods, produce, proteins, grains, baking items, and packaged products. Read brands or labels only when genuinely visible. Never invent an item. Include partially obscured possibilities with low or medium confidence and partial=true so the user can confirm them. Combine obvious duplicates only in combinedItems. Return JSON only with this shape: {"photos":[{"photoIndex":1,"area":"fridge|freezer|pantry|other","items":[{"name":"","brand":"","quantity":"","location":"","confidence":"high|medium|low","partial":false,"evidence":"brief visible clue"}]}],"combinedItems":[same item shape],"reviewNotes":["areas that may need another photo"]}.`;
    const primary =
      process.env.KITCHEN_VISION_MODEL || "google/gemma-4-31b-it:free";
    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "content-type": "application/json",
          "HTTP-Referer": "https://flowhf.com",
          "X-Title": "Flow Health & Fitness",
        },
        body: JSON.stringify({
          model: primary,
          models: [
            "thinkingmachines/inkling-small:free",
            "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
            "openrouter/free",
          ].filter((model) => model !== primary),
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                ...images.map((url) => ({
                  type: "image_url",
                  image_url: { url, detail: "high" },
                })),
              ],
            },
          ],
          max_tokens: 5000,
        }),
        signal: AbortSignal.timeout(90000),
      },
    );
    if (!response.ok) {
      await response.text();
      return Response.json(
        {
          error:
            response.status === 429
              ? "Kitchen photo analysis is busy right now. Please try again in about a minute."
              : "Kitchen photo analysis could not run. Please try again with a clear, well-lit photo.",
        },
        { status: response.status === 429 ? 503 : 502 },
      );
    }
    const raw = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const output = extractOutputText(raw)
      .replace(/^```json\s*|\s*```$/g, "")
      .trim();
    const start = output.indexOf("{");
    const end = output.lastIndexOf("}");
    if (start < 0 || end <= start)
      return Response.json(
        {
          error:
            "The vision service could not produce an inventory from that photo. Try a clearer, well-lit photo with the full shelf in frame.",
        },
        { status: 502 },
      );
    const text = output.slice(start, end + 1);
    const result = JSON.parse(text) as {
      photos?: Array<{ items?: Detection[] }>;
      combinedItems?: Detection[];
      reviewNotes?: string[];
    };
    const combined = result.combinedItems?.length
      ? result.combinedItems
      : result.photos?.flatMap((photo) => photo.items || []) || [];
    return Response.json({
      photos: result.photos || [],
      combinedItems: combined.slice(0, 150),
      reviewNotes: result.reviewNotes || [],
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Kitchen photo analysis failed.",
      },
      { status: 500 },
    );
  }
}
