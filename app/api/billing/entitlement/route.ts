import { resolveFlowAccess } from "../../../../lib/entitlement-server";

export async function GET(request: Request) {
  const entitlement = await resolveFlowAccess(request);
  if (!entitlement.ok) return entitlement.response;
  return Response.json({
    active: entitlement.access !== "free",
    access: entitlement.access,
    status: entitlement.status,
    qaPayment: entitlement.qaPayment,
    currentPeriodEnd: entitlement.currentPeriodEnd,
    offer: { name: "Flow+", amount: 1111, currency: "USD", interval: "month" },
  }, { headers: { "cache-control": "private, no-store" } });
}
