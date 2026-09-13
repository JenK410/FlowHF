import { env } from "cloudflare:workers";
import { resolveFlowAccess } from "../../../../lib/entitlement-server";

type BillingEnv = {
  STRIPE_RESTRICTED_KEY?: string;
  STRIPE_PRICE_ID?: string;
  STRIPE_TEST_RESTRICTED_KEY?: string;
  STRIPE_TEST_PRICE_ID?: string;
};

export async function POST(request: Request) {
  const entitlement = await resolveFlowAccess(request);
  if (!entitlement.ok) return entitlement.response;
  if (entitlement.access !== "free")
    return Response.json({ alreadyActive: true, access: entitlement.access });
  const billingEnv = env as unknown as BillingEnv;
  const testMode = entitlement.qaPayment;
  const key = testMode ? billingEnv.STRIPE_TEST_RESTRICTED_KEY : billingEnv.STRIPE_RESTRICTED_KEY;
  const priceId = testMode ? billingEnv.STRIPE_TEST_PRICE_ID : billingEnv.STRIPE_PRICE_ID;
  if (!key || (testMode && !priceId)) return Response.json({
    error: testMode
      ? "Sandbox checkout is not configured for this QA-payment account."
      : "Secure checkout is temporarily unavailable. Your Flow Reveal is saved.",
  }, { status: 503 });

  const origin = new URL(request.url).origin;
  const accountEmail = typeof entitlement.state?.accountEmail === "string"
    ? entitlement.state.accountEmail.trim().toLowerCase() : "";
  const form = new URLSearchParams({
    mode: "subscription",
    success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?checkout=canceled`,
    "line_items[0][quantity]": "1",
    client_reference_id: entitlement.userId,
    "metadata[flowhf_profile_id]": entitlement.profileId,
    "metadata[flowhf_billing_mode]": testMode ? "test" : "live",
    "subscription_data[metadata][flowhf_profile_id]": entitlement.profileId,
    "subscription_data[metadata][flowhf_billing_mode]": testMode ? "test" : "live",
    "subscription_data[description]": "Flow+ monthly membership",
    billing_address_collection: "auto",
    integration_identifier: `flowhf_web_${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`,
  });
  if (testMode && priceId) form.set("line_items[0][price]", priceId);
  else {
    form.set("line_items[0][price_data][currency]", "usd");
    form.set("line_items[0][price_data][unit_amount]", "1111");
    form.set("line_items[0][price_data][recurring][interval]", "month");
    form.set("line_items[0][price_data][product_data][name]", "Flow+");
    form.set("line_items[0][price_data][product_data][description]", "Full personalized meals, workouts, adaptation, and grocery tools");
  }
  if (accountEmail.includes("@")) form.set("customer_email", accountEmail);
  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const result = await stripeResponse.json() as { url?: string; error?: { message?: string } };
  if (!stripeResponse.ok || !result.url) return Response.json({ error: result.error?.message || "Checkout could not be started." }, { status: 502 });
  return Response.json({ url: result.url, mode: testMode ? "test" : "live" }, { headers: { "cache-control": "private, no-store" } });
}
