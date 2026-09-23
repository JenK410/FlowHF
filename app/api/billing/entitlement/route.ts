import { billingIdentity,billingFailure } from "../../../../lib/billing-server";
import {FLOW_PLUS_OFFER,BILLING_NO_STORE} from '../../../../lib/billing-lifecycle.mjs';

export async function GET(request: Request) {
 try {
  const entitlement = await billingIdentity(request);
  if (!entitlement.ok) return entitlement.response;
  return Response.json({
    active: entitlement.access !== "free",
    access: entitlement.access,
    status: entitlement.status,
    qaPayment: entitlement.qaPayment,
    currentPeriodEnd: entitlement.currentPeriodEnd,
    cancelAtPeriodEnd: entitlement.cancelAtPeriodEnd,
    cancelAt: entitlement.cancelAt,
    offer: FLOW_PLUS_OFFER,
  }, { headers: BILLING_NO_STORE });
 } catch(error){return billingFailure(error);}
}
