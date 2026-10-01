// Billing authority is exclusively verified identity + server grants/subscriptions.
// No preference, email, URL, or client role is an authorization input here.
export const FLOW_PLUS_OFFER = Object.freeze({name:'Flow+',amount:1111,currency:'USD',interval:'month',trialDays:7});
export const BILLING_NO_STORE = Object.freeze({'cache-control':'private, no-store'});
export class BillingError extends Error {
 constructor(message,status=400){super(message);this.name='BillingError';this.status=status;}
}
const object=value=>!!value && typeof value==='object' && !Array.isArray(value);
const id=(value,prefix)=>typeof value==='string' && value.length<=255 && new RegExp(`^${prefix}[A-Za-z0-9_]+$`).test(value);
export const stripeObjectId=value=>typeof value==='string'?value:object(value)?value.id:null;
/** @typedef {{id?:string,profileId:string|null,stripeCustomerId?:string|null,stripeSubscriptionId?:string|null,stripePriceId?:string|null,billingMode:'test'|'live',status:string,currentPeriodEnd?:string|null,cancelAtPeriodEnd?:boolean,cancelAt?:string|null,updatedAt?:string}} BillingRecord */
export function billingModeForIdentity(identity) {
 if(!identity?.ok || !identity.userId || !identity.profileId) throw new BillingError('Sign in to manage your membership.',401);
 return identity.qaPayment===true?'test':'live';
}
export function billingConfig(bindings,mode,{checkout=false,webhook=false}={}) {
 if(mode!=='test' && mode!=='live') throw new BillingError('Billing mode is unavailable.',503);
 // Deliberately separate lookups: absent TEST values must NEVER use LIVE values.
 const key=mode==='test'?bindings?.STRIPE_TEST_RESTRICTED_KEY:bindings?.STRIPE_RESTRICTED_KEY;
 const priceId=mode==='test'?bindings?.STRIPE_TEST_PRICE_ID:bindings?.STRIPE_PRICE_ID;
 const webhookSecret=mode==='test'?bindings?.STRIPE_TEST_WEBHOOK_SECRET:bindings?.STRIPE_WEBHOOK_SECRET;
 const configError=()=>new BillingError(mode==='test'?'Sandbox billing is not configured. No payment has been started.':'Secure billing is temporarily unavailable. Your Flow Reveal remains saved.',503);
 if((webhook || checkout) && (typeof webhookSecret!=='string' || !webhookSecret.startsWith('whsec_'))) throw configError();
 if(!webhook || checkout) {
  if(typeof key!=='string' || !new RegExp(`^[sr]k_${mode}_[A-Za-z0-9]+$`).test(key)) throw configError();
 }
 if(checkout && !id(priceId,'price_')) throw configError();
 return {mode,key,priceId,webhookSecret};
}
export function assertCheckoutAction(payload) {
 if(!object(payload) || Object.keys(payload).length!==1 || payload.action!=='flow_plus_monthly')
  throw new BillingError('Choose the monthly Flow+ membership. Other checkout inputs are not accepted.');
 return 'flow_plus_monthly';
}
export function assertStripeMode(value,mode) {
 if(!object(value) || typeof value.livemode!=='boolean' || value.livemode!==(mode==='live'))
  throw new BillingError('The billing environment did not match. Nothing was changed.',422);
}
export function assertCanonicalPrice(price,config,{existingSubscription=false}={}) {
 assertStripeMode(price,config.mode);
 if(price.id!==config.priceId || typeof price.active!=='boolean' || (!existingSubscription && price.active!==true) || price.currency!=='usd' || price.unit_amount!==1111 ||
  price.recurring?.interval!=='month' || price.recurring?.interval_count!==1 || price.type!=='recurring' ||
  !object(price.product) || price.product.name!=='Flow+' || typeof price.product.active!=='boolean' || (!existingSubscription && price.product.active!==true))
  throw new BillingError('The configured monthly Flow+ price needs administrator review. No checkout was created.',503);
 return price.id;
}
// A known, already-owned monthly Flow+ subscription retains its actual existing
// price. This is renewal compatibility, not another offered tier or migration.
export function existingRenewalPriceId(subscription,existing) {
 const items=subscription?.items?.data;
 if(!existing || existing.status==='checkout_initiated' || existing.stripeSubscriptionId!==subscription?.id ||
  !Array.isArray(items) || items.length!==1 || !id(items[0].price?.id,'price_')) return null;
 if(existing.stripePriceId && existing.stripePriceId!==items[0].price.id) throw new BillingError('The saved subscription price changed and requires administrator review.',422);
 return existing.stripePriceId || items[0].price.id;
}
export function assertExistingFlowPlusPrice(price,priceId,mode) {
 assertStripeMode(price,mode);
 if(price.id!==priceId || typeof price.active!=='boolean' || price.currency!=='usd' || !Number.isSafeInteger(price.unit_amount) || price.unit_amount<=0 ||
  price.type!=='recurring' || price.recurring?.interval!=='month' || price.recurring?.interval_count!==1 ||
  !object(price.product) || price.product.name!=='Flow+' || typeof price.product.active!=='boolean')
  throw new BillingError('The existing monthly Flow+ product requires administrator review. No subscription was changed.',422);
 return price.id;
}
export function checkoutForm(identity,config,origin='https://flowhf.com',recordId=`billing:${config.mode}:${crypto.randomUUID()}`) {
 if(billingModeForIdentity(identity)!==config.mode || !id(config.priceId,'price_')) throw new BillingError('Billing configuration needs review.',503);
 // Origin is a server constant/config, never a request Host, redirect, or posted URL.
 const target=new URL(origin);
 if(target.protocol!=='https:' || target.origin!==origin || target.username || target.password) throw new BillingError('Billing return routes need administrator review.',503);
 const metadata={flowhf_profile_id:identity.profileId,flowhf_user_id:identity.userId,flowhf_billing_mode:config.mode,flowhf_billing_record_id:recordId};
 const form=new URLSearchParams({mode:'subscription',success_url:`${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
  cancel_url:`${origin}/?checkout=canceled`,'line_items[0][quantity]':'1','line_items[0][price]':config.priceId,
  client_reference_id:identity.userId,billing_address_collection:'auto','subscription_data[description]':'Flow+ monthly membership',
  'subscription_data[trial_period_days]':String(FLOW_PLUS_OFFER.trialDays),
  integration_identifier:`flowhf_web_${crypto.randomUUID().replaceAll('-','').slice(0,8)}`});
 for(const [key,value] of Object.entries(metadata)){form.set(`metadata[${key}]`,value);form.set(`subscription_data[metadata][${key}]`,value);}
 return form;
}
export function checkoutInitiation(session,identity,config,form) {
 assertCheckoutOwnership(session,identity,config.mode);
 const recordId=form.get('metadata[flowhf_billing_record_id]');
 if(!recordId?.startsWith(`billing:${config.mode}:`) || session.metadata.flowhf_billing_record_id!==recordId)
  throw new BillingError('Checkout reconciliation identity did not match.',422);
 const customer=stripeObjectId(session.customer),subscription=stripeObjectId(session.subscription);
 if((customer && !id(customer,'cus_')) || (subscription && !id(subscription,'sub_'))) throw new BillingError('Invalid checkout billing identity.',422);
 return {id:recordId,profileId:identity.profileId,guestSessionId:null,stripeCustomerId:customer || null,stripeSubscriptionId:subscription || null,
  stripePriceId:config.priceId,billingMode:config.mode,status:'checkout_initiated',currentPeriodEnd:null};
}
/** @param {Record<string,any>} session @param {{userId:string,profileId:string}} identity @param {'test'|'live'} mode @param {BillingRecord|null} [boundSubscription] */
export function assertCheckoutOwnership(session,identity,mode,boundSubscription=null) {
 assertStripeMode(session,mode);
 const meta=session.metadata;
 const legacyBound=boundSubscription?.profileId===identity.profileId && boundSubscription.billingMode===mode && boundSubscription.status!=='checkout_initiated' &&
  id(boundSubscription.stripeSubscriptionId,'sub_') && boundSubscription.stripeSubscriptionId===stripeObjectId(session.subscription) &&
  id(boundSubscription.stripeCustomerId,'cus_') && boundSubscription.stripeCustomerId===stripeObjectId(session.customer) &&
  meta?.flowhf_user_id==null && meta?.flowhf_billing_record_id==null;
 if(!id(session.id,'cs_') || session.mode!=='subscription' || session.client_reference_id!==identity.userId ||
  !object(meta) || meta.flowhf_profile_id!==identity.profileId || (meta.flowhf_user_id!==identity.userId && !legacyBound) || meta.flowhf_billing_mode!==mode)
  throw new BillingError('This checkout does not belong to the current FlowHF account.',403);
 return session;
}
export function assertReceiptExpansion(session,identity,mode) {
 const subscription=object(session.subscription)?session.subscription:null;
 if(!subscription) return;
 assertStripeMode(subscription,mode);
 if(!id(subscription.id,'sub_') || stripeObjectId(subscription.customer)!==stripeObjectId(session.customer) ||
  subscription.metadata?.flowhf_profile_id!==identity.profileId || subscription.metadata?.flowhf_billing_mode!==mode ||
  (subscription.metadata?.flowhf_user_id!=null && subscription.metadata.flowhf_user_id!==identity.userId))
  throw new BillingError('Receipt subscription identity needs review.',422);
 const invoice=object(subscription.latest_invoice)?subscription.latest_invoice:null;
 if(invoice) {
  assertStripeMode(invoice,mode);
  const reference=stripeObjectId(invoice.subscription) || stripeObjectId(invoice.parent?.subscription_details?.subscription);
  if(!id(invoice.id,'in_') || stripeObjectId(invoice.customer)!==stripeObjectId(session.customer) || (reference && reference!==subscription.id))
   throw new BillingError('Receipt invoice identity needs review.',422);
 }
}
const hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const safeEqual=(a,b)=>{if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;};
export async function verifyStripeSignature(raw,header,secret,now=Date.now()) {
 if(typeof raw!=='string' || typeof header!=='string' || header.length>4096 || typeof secret!=='string' || !secret.startsWith('whsec_') || !Number.isFinite(now)) return false;
 const parts=header.split(',').map(part=>part.trim().split('=',2));
 const timestamps=parts.filter(([name])=>name==='t').map(([,value])=>value);
 const signatures=parts.filter(([name,value])=>name==='v1' && /^[a-f0-9]{64}$/.test(value || '')).map(([,value])=>value);
 if(timestamps.length!==1 || !/^\d+$/.test(timestamps[0]) || !signatures.length) return false;
 const timestamp=Number(timestamps[0]);if(!Number.isSafeInteger(timestamp) || Math.abs(now/1000-timestamp)>300) return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const expected=hex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${timestamp}.${raw}`)));
 return signatures.some(signature=>safeEqual(expected,signature));
}
const lifecycleTypes=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed',
 'customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed']);
export function parseVerifiedBillingEvent(raw,mode) {
 let event;try{event=JSON.parse(raw);}catch{throw new BillingError('Malformed billing event.');}
 if(!object(event) || event.object!=='event' || !id(event.id,'evt_') || typeof event.type!=='string' || event.type.length>128 ||
  !Number.isSafeInteger(event.created) || event.created<=0 || !object(event.data) || !object(event.data.object)) throw new BillingError('Malformed billing event.');
 assertStripeMode(event,mode);assertStripeMode(event.data.object,mode);
 return {...event,supported:lifecycleTypes.has(event.type)};
}
export function eventSubscriptionId(event) {
 if(!event.supported) return null;
 const value=event.data.object;
 const subscription=event.type.startsWith('customer.subscription.')?value.id:
  stripeObjectId(value.subscription) || stripeObjectId(value.parent?.subscription_details?.subscription);
 if(!id(subscription,'sub_')) throw new BillingError('Billing event has no valid subscription identity.',422);
 if(event.type.startsWith('checkout.') && (!id(value.id,'cs_') || value.mode!=='subscription')) throw new BillingError('Invalid subscription checkout.',422);
 return subscription;
}
const allowedStatuses=new Set(['active','trialing','past_due','canceled','unpaid','incomplete','incomplete_expired','paused']);
function periodEnd(subscription) {
 const items=subscription.items?.data;
 const seconds=subscription.current_period_end ?? (Array.isArray(items) && items.length===1?items[0].current_period_end:null);
 return Number.isSafeInteger(seconds) && seconds>0 && Number.isFinite(new Date(seconds*1000).getTime())?new Date(seconds*1000).toISOString():null;
}
function unixDate(seconds) {
 return Number.isSafeInteger(seconds) && seconds>0 && Number.isFinite(new Date(seconds*1000).getTime())?new Date(seconds*1000).toISOString():null;
}
/** @param {{subscription:Record<string,any>,event:Record<string,any>,profile:{id:string,authUserId:string|null},existing?:BillingRecord|null,mode:'test'|'live',priceId:string|undefined}} input */
export function reconcileSubscriptionSnapshot({subscription,event,profile,existing=null,mode,priceId}) {
 assertStripeMode(subscription,mode);
 const subId=eventSubscriptionId(event),customer=stripeObjectId(subscription.customer),meta=subscription.metadata;
 if(subscription.id!==subId || subscription.object!=='subscription' || !id(customer,'cus_') || !allowedStatuses.has(subscription.status))
  throw new BillingError('The authoritative subscription needs review.',422);
 if(!profile?.id || !profile.authUserId || !object(meta) || meta.flowhf_profile_id!==profile.id || meta.flowhf_billing_mode!==mode ||
  (meta.flowhf_user_id!==profile.authUserId && !(existing?.stripeSubscriptionId===subId && existing.status!=='checkout_initiated' && meta.flowhf_user_id==null && meta.flowhf_billing_record_id==null)))
  throw new BillingError('Subscription ownership could not be established.',422);
 // New subscriptions must resolve the server-created checkout initiation row.
 // Existing bound legacy subscription rows are retained; never migrate by email.
 if(!existing || (existing.stripeSubscriptionId==null && (existing.status!=='checkout_initiated' || meta.flowhf_billing_record_id!==existing.id)))
  throw new BillingError('A server-owned checkout or existing subscription record is required.',422);
 if(meta.flowhf_billing_record_id!=null && meta.flowhf_billing_record_id!==existing.id)
  throw new BillingError('Subscription reconciliation record did not match.',422);
 if(existing && (existing.profileId!==profile.id || existing.billingMode!==mode || (existing.stripeSubscriptionId!=null && existing.stripeSubscriptionId!==subId) ||
  (existing.stripeCustomerId && existing.stripeCustomerId!==customer))) throw new BillingError('Subscription ownership did not match its saved record.',422);
 if(event.type.startsWith('checkout.')) assertCheckoutOwnership(event.data.object,{userId:profile.authUserId,profileId:profile.id},mode,existing);
 const eventCustomer=stripeObjectId(event.data.object.customer);
 if(eventCustomer && eventCustomer!==customer) throw new BillingError('Billing customer identity did not match.',422);
 const items=subscription.items?.data;
 if(!Array.isArray(items) || items.length!==1 || items[0].price?.id!==priceId || items[0].quantity!==1)
  throw new BillingError('The subscription does not use the configured monthly Flow+ price.',422);
 const end=periodEnd(subscription),invoice=subscription.latest_invoice;
 // Active is not enough for delayed/failed first payments. No invented trial is created.
 const invoiceSubscription=stripeObjectId(invoice?.subscription) || stripeObjectId(invoice?.parent?.subscription_details?.subscription);
 // Stripe's authoritative invoice state is `status === "paid"`. Some current
 // API projections omit the redundant `paid` boolean; when it is present an
 // explicit false still blocks access. Keep the expanded invoice identity,
 // customer, subscription, and mode checks so an unrelated/stale invoice can
 // never activate this subscription.
 const paidInvoice=object(invoice) && invoice.object==='invoice' && id(invoice.id,'in_') && invoice.livemode===(mode==='live') &&
  stripeObjectId(invoice.customer)===customer && (!invoiceSubscription || invoiceSubscription===subId) && invoice.status==='paid' && invoice.paid!==false;
 const status=subscription.status==='active' && !paidInvoice?'pending':subscription.status;
 if(typeof subscription.cancel_at_period_end!=='boolean') throw new BillingError('Invalid subscription cancellation state.',422);
 const cancelAt=subscription.cancel_at==null?null:unixDate(subscription.cancel_at);
 if(subscription.cancel_at!=null && !cancelAt) throw new BillingError('Invalid subscription cancellation date.',422);
 return {profileId:profile.id,guestSessionId:null,stripeCustomerId:customer,stripeSubscriptionId:subId,stripePriceId:priceId,
  billingMode:mode,status,currentPeriodEnd:end,cancelAtPeriodEnd:subscription.cancel_at_period_end || !!cancelAt,cancelAt};
}
export function subscriptionAllowsPremium(row,mode,now=Date.now()) {
 return !!row && row.billingMode===mode && ['active','trialing'].includes(row.status) && typeof row.currentPeriodEnd==='string' &&
  Number.isFinite(Date.parse(row.currentPeriodEnd)) && Date.parse(row.currentPeriodEnd)>now;
}
/**
 * @param {{profileId:string,grants?:Array<{profileId:string,kind:string,expiresAt?:string|null}>,subscriptions?:BillingRecord[],now?:number}} input
 * @returns {{access:'free'|'paid'|'qa',status:string,qaPayment:boolean,currentPeriodEnd:string|null,cancelAtPeriodEnd:boolean,cancelAt:string|null}}
 */
export function serverAccessFromRecords({profileId,grants=[],subscriptions=[],now=Date.now()}) {
 const current=grants.filter(grant=>grant.profileId===profileId && (!grant.expiresAt || Date.parse(grant.expiresAt)>now));
 const qa=current.some(grant=>grant.kind==='qa'),qaPayment=current.some(grant=>grant.kind==='qa_payment');
 const mode=qaPayment?'test':'live';
 const paid=subscriptions.find(row=>row.profileId===profileId && subscriptionAllowsPremium(row,mode,now));
 return {access:qa?'qa':paid?'paid':'free',status:qa?'qa':paid?.status || 'none',qaPayment,currentPeriodEnd:paid?.currentPeriodEnd || null,cancelAtPeriodEnd:!!paid?.cancelAtPeriodEnd,cancelAt:paid?.cancelAt || null};
}
// Existing table schema supports a single atomic event marker + subscription CAS.
// Capture row BEFORE fetching Stripe current state. A newer concurrent reconciliation
// invalidates that capture; retry fetches current state, never trusts old event payload.
export function billingTransactionStatements({event,profile,existing,next,nonce,updatedAt}) {
 if(!event?.id || !profile?.authUserId || next?.profileId!==profile.id || typeof nonce!=='string' || !nonce || !Number.isFinite(Date.parse(updatedAt)))
  throw new BillingError('Invalid billing reconciliation.',422);
 const fields=['id','profileId','stripeCustomerId','stripeSubscriptionId','stripePriceId','billingMode','status','currentPeriodEnd','cancelAtPeriodEnd','cancelAt','updatedAt'];
 const columns=['id','profile_id','stripe_customer_id','stripe_subscription_id','stripe_price_id','billing_mode','status','current_period_end','cancel_at_period_end','cancel_at','updated_at'];
 const rowPredicate=existing?`EXISTS (SELECT 1 FROM subscriptions WHERE ${columns.map(column=>`${column} IS ?`).join(' AND ')})`:
  'NOT EXISTS (SELECT 1 FROM subscriptions WHERE stripe_subscription_id = ?)';
 const oldParams=existing?fields.map(field=>field==='cancelAtPeriodEnd'?(existing.cancelAtPeriodEnd?1:0):existing[field]??null):[next.stripeSubscriptionId];
 const claim={sql:`INSERT INTO stripe_webhook_events (id,event_type,processed_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM profiles WHERE id = ? AND auth_user_id = ?) AND ${rowPredicate}`,
  params:[event.id,event.type,nonce,profile.id,profile.authUserId,...oldParams]};
 const marker='EXISTS (SELECT 1 FROM stripe_webhook_events WHERE id = ? AND processed_at = ?)';
 const values=[next.profileId,next.stripeCustomerId,next.stripeSubscriptionId,next.stripePriceId,next.billingMode,next.status,next.currentPeriodEnd,next.cancelAtPeriodEnd?1:0,next.cancelAt,updatedAt];
 const change=existing?{sql:`UPDATE subscriptions SET guest_session_id=NULL,profile_id=?,stripe_customer_id=?,stripe_subscription_id=?,stripe_price_id=?,billing_mode=?,status=?,current_period_end=?,cancel_at_period_end=?,cancel_at=?,updated_at=? WHERE id = ? AND ${marker} AND ${rowPredicate}`,
  params:[...values,existing.id,event.id,nonce,...oldParams]}:
  {sql:`INSERT INTO subscriptions (id,profile_id,stripe_customer_id,stripe_subscription_id,stripe_price_id,billing_mode,status,current_period_end,cancel_at_period_end,cancel_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${marker} AND ${rowPredicate}`,
   params:[`stripe:${next.billingMode}:${next.stripeSubscriptionId}`,...values,event.id,nonce,...oldParams]};
 return [claim,change];
}
export function billingCallbackIsCurrent(guard,frame,sessionUserId) {
 return !!frame?.owner && guard.matches(frame) && sessionUserId===frame.owner;
}
export function entitlementProjection(payload,responseOk=true) {
 const active=responseOk && payload?.active===true &&
  ((payload.access==='qa' && payload.status==='qa') || (payload.access==='paid' && ['active','trialing'].includes(payload.status)));
 return {active:!!active,access:active?payload.access:'free',status:active?payload.status:'none',
  currentPeriodEnd:active && typeof payload.currentPeriodEnd==='string'?payload.currentPeriodEnd:null,
  cancelAtPeriodEnd:!!(active && payload.access==='paid' && payload.cancelAtPeriodEnd===true),
  cancelAt:active && payload.access==='paid' && typeof payload.cancelAt==='string'?payload.cancelAt:null};
}
export function billingReceiptTotals(session,invoice=null) {
 const validCurrency=value=>typeof value==='string' && /^[a-z]{3}$/i.test(value);
 const validAmount=value=>Number.isSafeInteger(value) && value>=0;
 if(validCurrency(session?.currency) && validAmount(session?.amount_total)) return {amountTotal:session.amount_total,currency:session.currency.toUpperCase()};
 if(validCurrency(invoice?.currency) && validAmount(invoice?.amount_paid)) return {amountTotal:invoice.amount_paid,currency:invoice.currency.toUpperCase()};
 return {amountTotal:null,currency:null};
}
export function premiumAccessDecision(authority) {
 if(!authority?.ok || authority.access==='paid' || authority.access==='qa') return authority;
 return {ok:false,response:Response.json({error:'Flow+ is required for this feature.',code:'FLOW_PLUS_REQUIRED',upgrade:FLOW_PLUS_OFFER},
  {status:403,headers:BILLING_NO_STORE})};
}
