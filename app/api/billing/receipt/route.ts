import {billingIdentity,identityConfig,createBillingClient,billingFailure} from '../../../../lib/billing-server';
import {BillingError,BILLING_NO_STORE,assertCheckoutOwnership,stripeObjectId,billingReceiptTotals,assertReceiptExpansion} from '../../../../lib/billing-lifecycle.mjs';
import {getDb} from '../../../../db';
import {subscriptions} from '../../../../db/schema';
import {and,eq} from 'drizzle-orm';

export async function GET(request:Request) {
 try {
  // Authenticate and resolve server-owned mode BEFORE any provider lookup.
  const identity=await billingIdentity(request);if(!identity.ok) return identity.response;
  const checkoutId=new URL(request.url).searchParams.get('session_id') || '';
  if(!/^cs_[A-Za-z0-9_]{1,240}$/.test(checkoutId)) throw new BillingError('A valid checkout confirmation is required.');
  const config=identityConfig(identity),client=createBillingClient(config);
  if((config.mode==='test')!==checkoutId.startsWith('cs_test_')) throw new BillingError('This checkout does not match the account billing environment.',403);
  const session=await client.request(`/v1/checkout/sessions/${encodeURIComponent(checkoutId)}?expand%5B%5D=subscription.latest_invoice`);
  let boundSubscription=null;
  if(session.metadata?.flowhf_user_id==null && session.metadata?.flowhf_billing_record_id==null) {
   const subscriptionId=stripeObjectId(session.subscription);
   if(typeof subscriptionId==='string') boundSubscription=(await getDb().select().from(subscriptions).where(and(
    eq(subscriptions.profileId,identity.profileId),eq(subscriptions.billingMode,config.mode),eq(subscriptions.stripeSubscriptionId,subscriptionId))).limit(1))[0] || null;
  }
  assertCheckoutOwnership(session,identity,config.mode,boundSubscription);
  assertReceiptExpansion(session,identity,config.mode);
  const subscription=session.subscription && typeof session.subscription==='object'?session.subscription:null;
  const invoice=subscription?.latest_invoice && typeof subscription.latest_invoice==='object'?subscription.latest_invoice:null;
  // Read-only receipt: success URL/session payment flag NEVER writes entitlement.
  return Response.json({paid:session.payment_status==='paid' || (invoice?.status==='paid' && invoice.paid!==false),
   status:subscription?.status || session.status || 'processing',mode:config.mode,
   customerEmail:session.customer_details?.email || session.customer_email || null,
   ...billingReceiptTotals(session,invoice),
   invoiceNumber:invoice?.number || null,hostedInvoiceUrl:invoice?.hosted_invoice_url || null,invoicePdf:invoice?.invoice_pdf || null,
   subscriptionId:stripeObjectId(session.subscription) || null},{headers:BILLING_NO_STORE});
 }catch(error){return billingFailure(error);}
}
