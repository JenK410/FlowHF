export const PRODUCT_EVENT_NAMES=Object.freeze([
 'landing_viewed','pricing_viewed','signup_started','signup_completed','checkout_started','trial_started',
 'onboarding_started','onboarding_completed','plan_generated','workout_started','workout_completed',
 'adjust_my_day_used','second_workout_completed','checkin_completed','trial_converted','invoice_paid',
 'invoice_payment_failed','cancellation_started','cancellation_completed','subscription_ended','feedback_submitted'
]);
const names=new Set(PRODUCT_EVENT_NAMES),token=/^[A-Za-z0-9:_-]+$/;
const short=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&token.test(value)?value:null;
export function validateProductEvent(input,now=Date.now()) {
 if(!input||typeof input!=='object'||Array.isArray(input)||!names.has(input.name)) throw new TypeError('Unknown product event.');
 const id=short(input.id,100),anonymousId=short(input.anonymousId,100),appVersion=short(input.appVersion,80);
 const occurred=Date.parse(input.occurredAt);
 if(!id||!anonymousId||!appVersion||!Number.isFinite(occurred)||occurred>now+300000||occurred<now-30*86400000) throw new TypeError('Invalid product event.');
 const source=short(input.acquisitionSource,100),campaign=short(input.campaign,120);
 const deviceClass=['mobile','tablet','desktop','unknown'].includes(input.deviceClass)?input.deviceClass:'unknown';
 const metadata=input.metadata==null?null:input.metadata;
 if(metadata!==null&&(!metadata||typeof metadata!=='object'||Array.isArray(metadata))) throw new TypeError('Invalid event metadata.');
 const allowed={};
 for(const key of ['screen','method','sequence','reason']) if(metadata&&metadata[key]!=null) {
  if(key==='sequence'&&Number.isSafeInteger(metadata[key])&&metadata[key]>=1&&metadata[key]<=100) allowed[key]=metadata[key];
  else if(key!=='sequence'&&short(metadata[key],80)) allowed[key]=metadata[key];
 }
 return {id,name:input.name,anonymousId,appVersion,occurredAt:new Date(occurred).toISOString(),acquisitionSource:source,campaign,deviceClass,metadata:Object.keys(allowed).length?allowed:null};
}
export function stripeLifecycleEvents(event,next,existing) {
 const names=[];
 if(event.type==='customer.subscription.created'&&next?.status==='trialing') names.push('trial_started');
 if(event.type==='invoice.paid') {
  names.push('invoice_paid');
  if(existing?.status==='trialing'&&next?.status==='active') names.push('trial_converted');
 }
 if(event.type==='invoice.payment_failed') names.push('invoice_payment_failed');
 if(event.type==='customer.subscription.deleted') names.push('cancellation_completed','subscription_ended');
 return names;
}
/** @param {{id:string,name:string,profileId:string|null,anonymousId?:string|null,environment?:string,source?:string|null,campaign?:string|null,deviceClass?:string,appVersion:string,metadata?:Record<string,unknown>|null,occurredAt:string}} value */
export function analyticsInsertStatement({id,name,profileId,anonymousId=null,environment='production',source=null,campaign=null,deviceClass='server',appVersion,metadata=null,occurredAt}) {
 return {sql:'INSERT OR IGNORE INTO product_events (id,name,anonymous_id,profile_id,environment,acquisition_source,campaign,device_class,app_version,metadata_json,occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',params:[id,name,anonymousId,profileId,environment,source,campaign,deviceClass,appVersion,metadata?JSON.stringify(metadata):null,occurredAt]};
}
