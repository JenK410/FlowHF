import { requireAccountAccess } from "../../../../lib/account-access-server";

const outputText = (value: {
  choices?: Array<{ message?: { content?: string } }>;
}) => value.choices?.[0]?.message?.content || "";

export async function POST(request: Request) {
  const entitlement = await requireAccountAccess(request);
  if (!entitlement.ok) return entitlement.response;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host)
        return Response.json(
          { error: "This meal scan was rejected." },
          { status: 403 },
        );
    } catch {
      return Response.json(
        { error: "This meal scan was rejected." },
        { status: 403 },
      );
    }
  }
  const key = process.env.KITCHEN_VISION_API_KEY;
  if (!key)
    return Response.json(
      { error: "Meal scanning is temporarily unavailable." },
      { status: 503 },
    );
  try {
    const body = (await request.json()) as { image?: string };
    if (
      !body.image ||
      !/^data:image\/(?:jpeg|png|webp);base64,/i.test(body.image)
    )
      return Response.json(
        { error: "Add a supported meal photo." },
        { status: 400 },
      );
    const prompt = `Analyze this plated meal photo. Identify the most likely dish and every visible component, estimate portions conservatively, and estimate nutrition per whole photographed plate. Never claim certainty from a photo. Return JSON only: {"name":"","ingredients":"one estimated ingredient and portion per line","servings":1,"calories":0,"protein":0,"carbs":0,"fat":0,"confidence":"high|medium|low","notes":"brief uncertainty and what the user should correct"}. Calories and macros must be internally plausible. The user will review and edit every value.`;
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
            "openrouter/free",
          ].filter((model) => model !== primary),
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: { url: body.image, detail: "high" },
                },
              ],
            },
          ],
          max_tokens: 1200,
        }),
        signal: AbortSignal.timeout(90000),
      },
    );
    if (!response.ok)
      return Response.json(
        {
          error:
            response.status === 429
              ? "Meal scanning is busy. Try again in a minute."
              : "The meal photo could not be analyzed.",
        },
        { status: response.status === 429 ? 503 : 502 },
      );
    const raw = outputText(await response.json())
      .replace(/^```json\s*|\s*```$/g, "")
      .trim();
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start)
      return Response.json(
        { error: "The meal photo could not be read clearly." },
        { status: 502 },
      );
    const result = JSON.parse(raw.slice(start, end + 1));
    return Response.json({
      meal: {
        name: String(result.name || "Scanned meal"),
        ingredients: String(result.ingredients || ""),
        servings: Math.max(1, Number(result.servings) || 1),
        calories: Math.max(0, Math.round(Number(result.calories) || 0)),
        protein: Math.max(0, Math.round(Number(result.protein) || 0)),
        carbs: Math.max(0, Math.round(Number(result.carbs) || 0)),
        fat: Math.max(0, Math.round(Number(result.fat) || 0)),
        confidence: ["high", "medium", "low"].includes(result.confidence)
          ? result.confidence
          : "low",
        notes: String(
          result.notes ||
            "Review the estimated ingredients and portions before saving.",
        ),
      },
    });
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Meal scanning failed.",
      },
      { status: 500 },
    );
  }
}
