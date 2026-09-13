import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { stripeWebhookEvents, subscriptions } from "../../../../db/schema";

type WebhookEnv = { STRIPE_WEBHOOK_SECRET?: string; STRIPE_TEST_WEBHOOK_SECRET?: string };
const bytesToHex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
async function verify(raw: string, header: string, secret: string) {
  const values: Record<string, string> = {};
  for (const part of header.split(",")) {
    const [key, value] = part.split("=", 2);
    if (key && value) values[key] = value;
  }
  if (
    !values.t ||
    !values.v1 ||
    Math.abs(Date.now() / 1000 - Number(values.t)) > 300
  )
    return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return safeEqual(
    bytesToHex(
      await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(`${values.t}.${raw}`),
      ),
    ),
    values.v1,
  );
}

export async function POST(request: Request) {
  const webhookEnv = env as unknown as WebhookEnv;
  const secrets = [webhookEnv.STRIPE_WEBHOOK_SECRET, webhookEnv.STRIPE_TEST_WEBHOOK_SECRET].filter(Boolean) as string[];
  if (!secrets.length) return new Response("Webhook not configured", { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("stripe-signature") || "";
  const valid = (await Promise.all(secrets.map((secret) => verify(raw, signature, secret)))).some(Boolean);
  if (!valid)
    return new Response("Invalid signature", { status: 400 });
  const event = JSON.parse(raw) as {
    id: string;
    type: string;
    data: { object: Record<string, unknown> };
  };
  const object = event.data.object as Record<string, any>;
  const profileId = object.metadata?.flowhf_profile_id;
  const db = getDb();
  const prior = await db
    .select({ id: stripeWebhookEvents.id })
    .from(stripeWebhookEvents)
    .where(eq(stripeWebhookEvents.id, event.id))
    .limit(1);
  if (prior[0]) return Response.json({ received: true, duplicate: true });
  if (event.type === "checkout.session.completed") {
    if (!profileId)
      return Response.json(
        { error: "Authenticated profile metadata is required." },
        { status: 422 },
      );
    const subscriptionId =
      typeof object.subscription === "string" ? object.subscription : null;
    await db
      .insert(subscriptions)
      .values({
        id: event.id,
        profileId,
        guestSessionId: null,
        stripeCustomerId:
          typeof object.customer === "string" ? object.customer : null,
        stripeSubscriptionId: subscriptionId,
        billingMode: object.metadata?.flowhf_billing_mode === "test" ? "test" : "live",
        status: "pending",
      })
      .onConflictDoUpdate({
        target: subscriptions.id,
        set: {
          profileId,
          guestSessionId: null,
          status: "pending",
          billingMode: object.metadata?.flowhf_billing_mode === "test" ? "test" : "live",
          updatedAt: new Date().toISOString(),
        },
      });
  } else if (event.type.startsWith("customer.subscription.")) {
    const stripeSubscriptionId = String(object.id || "");
    const periodEnd = object.current_period_end
      ? new Date(Number(object.current_period_end) * 1000).toISOString()
      : null;
    const existing = await db
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId))
      .limit(1);
    if (existing[0])
      await db
        .update(subscriptions)
        .set({
          profileId: profileId || undefined,
          guestSessionId: null,
          status: String(object.status || "none"),
          billingMode: object.metadata?.flowhf_billing_mode === "test" ? "test" : "live",
          currentPeriodEnd: periodEnd,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(subscriptions.id, existing[0].id));
    else if (profileId)
      await db
        .insert(subscriptions)
        .values({
          id: event.id,
          profileId,
          guestSessionId: null,
          stripeSubscriptionId,
          billingMode: object.metadata?.flowhf_billing_mode === "test" ? "test" : "live",
          status: String(object.status || "none"),
          currentPeriodEnd: periodEnd,
        });
  }
  await db
    .insert(stripeWebhookEvents)
    .values({ id: event.id, eventType: event.type })
    .onConflictDoNothing();
  return Response.json({ received: true });
}
