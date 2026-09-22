import {readBoundedText} from '../../../../lib/request-admission.mjs';
import {and,eq,inArray,isNotNull} from 'drizzle-orm';
import {getDb} from '../../../../db';
import {subscriptions} from '../../../../db/schema';
import {billingIdentity,identityConfig,createBillingClient,billingFailure,stripeHostedUrl} from '../../../../lib/billing-server';
import {BillingError,BILLING_NO_STORE} from '../../../../lib/billing-lifecycle.mjs';

export async function POST(request:Request) {
 try {
  const identity=await billingIdentity(request);if(!identity.ok)return identity.response;
  if((await readBoundedText(request,512)).trim()) throw new BillingError('Billing management does not accept account or customer inputs.');
  const config=identityConfig(identity);
  const rows=await getDb().select({customer:subscriptions.stripeCustomerId}).from(subscriptions).where(and(
   eq(subscriptions.profileId,identity.profileId),eq(subscriptions.billingMode,config.mode),
   inArray(subscriptions.status,['active','trialing','past_due']),isNotNull(subscriptions.stripeCustomerId)));
  const customers=[...new Set(rows.map(row=>row.customer).filter(Boolean))];
  if(customers.length!==1) throw new BillingError(customers.length?'Billing records need administrator review.':'No active Stripe customer was found for this account.',customers.length?409:404);
  const result=await createBillingClient(config).request('/v1/billing_portal/sessions',new URLSearchParams({customer:customers[0]!,return_url:'https://flowhf.com/?billing=returned'}));
  // Opening a portal does not cancel, revoke, or mutate a subscription/grant.
  return Response.json({url:stripeHostedUrl(result.url),mode:config.mode},{headers:BILLING_NO_STORE});
 }catch(error){return billingFailure(error);}
}
