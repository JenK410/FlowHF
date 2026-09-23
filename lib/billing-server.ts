import {env} from 'cloudflare:workers';
import {AdmissionError} from './request-admission.mjs';
import {resolveFlowAccess} from './entitlement-server';
import {BillingError,BILLING_NO_STORE,billingConfig,billingModeForIdentity} from './billing-lifecycle.mjs';

export async function billingIdentity(request:Request) {
 const identity=await resolveFlowAccess(request);
 if(!identity.ok) return identity;
 const expected=request.headers.get('x-flowhf-expected-user');
 if(expected && expected!==identity.userId) throw new BillingError('The signed-in account changed. Retry from the current account.',409);
 return identity;
}
export function modeConfig(mode:'test'|'live',options:{checkout?:boolean;webhook?:boolean}={}) {
 return billingConfig(env,mode,options);
}
export function identityConfig(identity:Parameters<typeof billingModeForIdentity>[0],checkout=false) {
 return modeConfig(billingModeForIdentity(identity),{checkout});
}
export function billingFailure(error:unknown) {
 return Response.json({error:error instanceof BillingError||error instanceof AdmissionError?error.message:'Billing could not be verified right now. Your saved information has not changed. Please retry.'},
  {status:error instanceof BillingError||error instanceof AdmissionError?error.status:503,headers:BILLING_NO_STORE});
}
// Preserve existing REST transport and dependency/API versions; per-request,
// mode-specific client, never a global SDK key or mutable credential fallback.
export function createBillingClient(config:ReturnType<typeof modeConfig>) {
 return {async request(path:string,form?:URLSearchParams) {
  if(!path.startsWith('/v1/') || path.includes('://')) throw new BillingError('Invalid billing operation.');
  const response=await fetch(`https://api.stripe.com${path}`,{method:form?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(10000),
   headers:{Authorization:`Bearer ${config.key}`,...(form?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(form?{body:form}:{})});
  let result:Record<string,any>;try{result=await response.json();}catch{throw new BillingError('The billing provider returned an incomplete response. Please retry.',502);}
  if(!response.ok || !result || typeof result!=='object' || Array.isArray(result)) {
   const providerError=result && typeof result==='object' && !Array.isArray(result) && result.error && typeof result.error==='object'?result.error:null;
   // Keep provider details out of the client response while retaining a safe,
   // secret-free production diagnostic. Stripe request IDs, error types, codes,
   // and parameter names are safe operational metadata; messages and payloads
   // can contain account data and are deliberately excluded.
   console.error('FlowHF billing provider rejection',{
    status:response.status,
    requestId:response.headers.get('request-id'),
    type:typeof providerError?.type==='string'?providerError.type:null,
    code:typeof providerError?.code==='string'?providerError.code:null,
    param:typeof providerError?.param==='string'?providerError.param:null,
   });
   throw new BillingError('The billing provider could not complete this request. Please retry.',502);
  }
  return result;
 }};
}
export function stripeHostedUrl(value:unknown) {
 if(typeof value!=='string') throw new BillingError('The secure billing link was unavailable.',502);
 let url;try{url=new URL(value);}catch{throw new BillingError('The secure billing link was unavailable.',502);}
 if(url.protocol!=='https:' || !['checkout.stripe.com','billing.stripe.com'].includes(url.hostname) || url.username || url.password)
  throw new BillingError('The secure billing link was invalid.',502);
 return url.href;
}
