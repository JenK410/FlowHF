import { env } from "cloudflare:workers";
import {
  isFlowHFOwner,
  verifiedUser,
} from "../../../../lib/supabase-auth-server";
import { getDb } from "../../../../db";
import { profiles } from "../../../../db/schema";
import { eq } from "drizzle-orm";

type BillingEnv = { STRIPE_RESTRICTED_KEY?: string; STRIPE_TEST_RESTRICTED_KEY?: string };
const cookieValue = (request: Request, name: string) =>
  request.headers
    .get("cookie")
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`))
    ?.slice(name.length + 1);

export async function GET(request: Request) {
  const requestUrl = new URL(request.url),
    checkoutId = requestUrl.searchParams.get("session_id") || "";
  if (!checkoutId.startsWith("cs_"))
    return Response.json(
      { error: "A valid checkout confirmation is required." },
      { status: 400 },
    );
  const billingEnv = env as unknown as BillingEnv;
  const key = checkoutId.startsWith("cs_test_")
    ? billingEnv.STRIPE_TEST_RESTRICTED_KEY
    : billingEnv.STRIPE_RESTRICTED_KEY;
  if (!key) return Response.json(
    { error: "Billing details are temporarily unavailable." },
    { status: 503 },
  );
  const stripeResponse = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(checkoutId)}?expand%5B%5D=subscription.latest_invoice`,
    { headers: { Authorization: `Bearer ${key}` } },
  );
  const session = (await stripeResponse.json()) as Record<string, any>;
  if (!stripeResponse.ok)
    return Response.json(
      {
        error:
          session.error?.message || "Stripe could not retrieve this purchase.",
      },
      { status: 502 },
    );
  const user = await verifiedUser(request),
    sessionOwner = String(
      session.metadata?.flowhf_session_id || session.client_reference_id || "",
    ),
    profileOwner = String(session.metadata?.flowhf_profile_id || ""),
    ownsGuest =
      !!sessionOwner && sessionOwner === cookieValue(request, "flowhf_session");
  const accountProfile = user
    ? await getDb()
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.authUserId, user.id))
        .limit(1)
    : [];
  const ownsAccount =
    !!user && !!profileOwner && profileOwner === accountProfile[0]?.id;
  if (!ownsGuest && !ownsAccount && !isFlowHFOwner(user))
    return Response.json(
      { error: "This purchase belongs to a different FlowHF session." },
      { status: 403 },
    );
  const subscription =
      typeof session.subscription === "object" ? session.subscription : null,
    invoice =
      subscription && typeof subscription.latest_invoice === "object"
        ? subscription.latest_invoice
        : null;
  return Response.json({
    paid: session.payment_status === "paid" || invoice?.status === "paid",
    status: subscription?.status || session.status || "processing",
    customerEmail:
      session.customer_details?.email || session.customer_email || null,
    amountTotal: session.amount_total || invoice?.amount_paid || 0,
    currency: String(
      session.currency || invoice?.currency || "usd",
    ).toUpperCase(),
    invoiceNumber: invoice?.number || null,
    hostedInvoiceUrl: invoice?.hosted_invoice_url || null,
    invoicePdf: invoice?.invoice_pdf || null,
    subscriptionId: subscription?.id || session.subscription || null,
  });
}
