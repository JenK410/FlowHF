import {readBoundedText} from '../../../../lib/request-admission.mjs';
import {billingIdentity,identityConfig,createBillingClient,billingFailure,stripeHostedUrl} from '../../../../lib/billing-server';
import {BillingError,BILLING_NO_STORE,assertCheckoutAction,assertCanonicalPrice,checkoutForm,checkoutInitiation} from '../../../../lib/billing-lifecycle.mjs';
import {getDb} from '../../../../db';
import {subscriptions} from '../../../../db/schema';

export async function POST(request:Request) {
 try {
  const entitlement=await billingIdentity(request);
  if(!entitlement.ok) return entitlement.response;
  const raw=await readBoundedText(request,512);if(new TextEncoder().encode(raw).length>512) throw new BillingError('Checkout request is too large.',413);
  let payload;try{payload=JSON.parse(raw);}catch{throw new BillingError('Choose the monthly Flow+ membership.');}
  assertCheckoutAction(payload);
  if(entitlement.access!=='free') return Response.json({alreadyActive:true,access:entitlement.access,currentPeriodEnd:entitlement.currentPeriodEnd,cancelAtPeriodEnd:entitlement.cancelAtPeriodEnd,cancelAt:entitlement.cancelAt},{headers:BILLING_NO_STORE});
  const config=identityConfig(entitlement,true),client=createBillingClient(config);
  const price=await client.request(`/v1/prices/${encodeURIComponent(config.priceId!)}?expand%5B%5D=product`);
  assertCanonicalPrice(price,config);
  const form=checkoutForm(entitlement,config),result=await client.request('/v1/checkout/sessions',form);
  const initiated=checkoutInitiation(result,entitlement,config,form),url=stripeHostedUrl(result.url);
  // Same server-owned subscriptions table; initiation never grants premium.
  await getDb().insert(subscriptions).values(initiated);
  return Response.json({url,mode:config.mode},{headers:BILLING_NO_STORE});
 } catch(error){return billingFailure(error);}
}
