import {readBoundedText} from '../../../../lib/request-admission.mjs';
import {env} from 'cloudflare:workers';
import {eq} from 'drizzle-orm';
import {getDb} from '../../../../db';
import {profiles,subscriptions,stripeWebhookEvents,accessGrants} from '../../../../db/schema';
import {modeConfig,createBillingClient,billingFailure} from '../../../../lib/billing-server';
import {BillingError,BILLING_NO_STORE,verifyStripeSignature,parseVerifiedBillingEvent,eventSubscriptionId,reconcileSubscriptionSnapshot,billingTransactionStatements,assertCanonicalPrice,existingRenewalPriceId,assertExistingFlowPlusPrice} from '../../../../lib/billing-lifecycle.mjs';
import {analyticsInsertStatement,stripeLifecycleEvents} from '../../../../lib/product-analytics.mjs';

export async function processBillingWebhook(request:Request,mode:'live'|'test') {
 try {
  const signatureConfig=modeConfig(mode,{webhook:true});
  const raw=await readBoundedText(request,262144);if(new TextEncoder().encode(raw).length>262144) throw new BillingError('Billing event is too large.',413);
  if(!await verifyStripeSignature(raw,request.headers.get('stripe-signature') || '',signatureConfig.webhookSecret)) throw new BillingError('Invalid billing signature.');
  const event=parseVerifiedBillingEvent(raw,mode);
  if(!event.supported) return Response.json({received:true,ignored:true},{headers:BILLING_NO_STORE});
  const config=modeConfig(mode,{checkout:true,webhook:true}),client=createBillingClient(config),db=getDb();
  const prior=await db.select().from(stripeWebhookEvents).where(eq(stripeWebhookEvents.id,event.id)).limit(1);
  if(prior[0]) return Response.json({received:true,duplicate:true},{headers:BILLING_NO_STORE});
  const subscriptionId=eventSubscriptionId(event);
  // Capture before fetching current provider state, never apply old event status.
  const rows=await db.select().from(subscriptions).where(eq(subscriptions.stripeSubscriptionId,subscriptionId)).limit(1);
  let existing=rows[0] || null;
  const recordId=event.data.object.metadata?.flowhf_billing_record_id;
  if(!existing && typeof recordId==='string' && recordId.startsWith(`billing:${mode}:`) && recordId.length<=255)
   existing=(await db.select().from(subscriptions).where(eq(subscriptions.id,recordId)).limit(1))[0] || null;
  if(!existing) throw new BillingError('The server-owned checkout record is not available yet. The provider can retry.',503);
  const profileId=existing?.profileId || event.data.object.metadata?.flowhf_profile_id;
  if(typeof profileId!=='string' || profileId.length>255) throw new BillingError('Authenticated account provenance is required.',422);
  const owners=await db.select().from(profiles).where(eq(profiles.id,profileId)).limit(1),profile=owners[0];
  if(!profile?.authUserId) throw new BillingError('Authenticated account provenance is required.',422);
  if(mode==='test') {
   const grants=await db.select().from(accessGrants).where(eq(accessGrants.profileId,profile.id));
   if(!grants.some(grant=>grant.kind==='qa_payment' && (!grant.expiresAt || Date.parse(grant.expiresAt)>Date.now())))
    throw new BillingError('This account is not designated for sandbox payment testing.',422);
  }
  const subscription=await client.request(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}?expand%5B%5D=latest_invoice`);
  const renewalPriceId=existingRenewalPriceId(subscription,existing),selectedPriceId=renewalPriceId || config.priceId;
  // Establish owner/mode/customer/record identity before accepting old price data.
  const next=reconcileSubscriptionSnapshot({subscription,event,profile,existing,mode,priceId:selectedPriceId});
  const price=await client.request(`/v1/prices/${encodeURIComponent(selectedPriceId!)}?expand%5B%5D=product`);
  if(renewalPriceId) assertExistingFlowPlusPrice(price,renewalPriceId,mode);else assertCanonicalPrice(price,config);
  const revisionTime=new Date(Math.max(Date.now(),Date.parse(existing.updatedAt)+1)).toISOString();
  const statements=billingTransactionStatements({event,profile,existing,next,nonce:revisionTime,updatedAt:revisionTime});
  if(mode==='live'&&profile.verifiedEmail?.trim().toLowerCase()!=='jenniferkolar410@gmail.com') {
   const occurredAt=Number.isFinite(event.created)?new Date(event.created*1000).toISOString():revisionTime;
   for(const name of stripeLifecycleEvents(event,next,existing)) statements.push(analyticsInsertStatement({id:`analytics:${event.id}:${name}`,name,profileId:profile.id,environment:'production',appVersion:'stripe-webhook-v1',metadata:{reason:event.type},occurredAt}));
  }
  const database=env.DB;if(!database) throw new BillingError('Billing reconciliation storage is unavailable.',503);
  let result;
  try {result=await database.batch(statements.map((statement:{sql:string;params:(string|null)[]})=>database.prepare(statement.sql).bind(...statement.params)));}
  catch(error) {
   const duplicate=await db.select().from(stripeWebhookEvents).where(eq(stripeWebhookEvents.id,event.id)).limit(1);
   if(duplicate[0]) return Response.json({received:true,duplicate:true},{headers:BILLING_NO_STORE});
   throw error;
  }
  if(result.some(item=>!item.success) || result[0].meta.changes!==1 || result[1].meta.changes!==1)
   throw new BillingError('Billing changed during reconciliation. The provider can safely retry.',503);
  return Response.json({received:true},{headers:BILLING_NO_STORE});
 }catch(error){return billingFailure(error);}
}
// Established endpoint is LIVE only; TEST uses its separate handler/secret.
export async function POST(request:Request){return processBillingWebhook(request,'live');}
