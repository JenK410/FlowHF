import { env } from "cloudflare:workers";
import {eq} from "drizzle-orm";
import {getDb} from "../../../../db";
import {profiles} from "../../../../db/schema";
import {isFlowHFOwner, verifiedUser} from "../../../../lib/supabase-auth-server";

type BillingEnv = {STRIPE_RESTRICTED_KEY?:string; STRIPE_PRICE_ID?:string};
const cookieValue = (request:Request, name:string) => request.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(`${name}=`))?.slice(name.length+1);

export async function POST(request:Request) {
  const billingEnv = env as unknown as BillingEnv;
  if (!billingEnv.STRIPE_RESTRICTED_KEY || !billingEnv.STRIPE_PRICE_ID) return Response.json({error:"Secure checkout is being connected. Your questionnaire is saved on this device."},{status:503});
  const origin = new URL(request.url).origin;
  const sessionId = cookieValue(request,"flowhf_session") || crypto.randomUUID();
  const payload = await request.json().catch(()=>({})) as {email?:string};
  const user=await verifiedUser(request);
  if(!user)return Response.json({error:"Create an account or sign in before continuing to payment.",accountRequired:true},{status:401});
  if(isFlowHFOwner(user)) return Response.json({ownerAccess:true});
  let profileId:string|undefined;
  if(user){
    const existing=await getDb().select({id:profiles.id}).from(profiles).where(eq(profiles.authUserId,user.id)).limit(1);
    profileId=existing[0]?.id||`profile_${user.id}`;
    if(!existing[0]) await getDb().insert(profiles).values({id:profileId,authUserId:user.id,verifiedEmail:user.email?.toLowerCase()||null,displayName:typeof user.user_metadata?.display_name==="string"?user.user_metadata.display_name:null});
  }
  const form = new URLSearchParams({mode:"subscription",success_url:`${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,cancel_url:`${origin}/?checkout=canceled`,"line_items[0][price]":billingEnv.STRIPE_PRICE_ID,"line_items[0][quantity]":"1",client_reference_id:sessionId,"metadata[flowhf_session_id]":sessionId,"subscription_data[metadata][flowhf_session_id]":sessionId,"subscription_data[description]":"FlowHF monthly membership",billing_address_collection:"auto",integration_identifier:`flowhf_web_${crypto.randomUUID().replaceAll("-","").slice(0,8)}`});
  if(profileId){form.set("metadata[flowhf_profile_id]",profileId);form.set("subscription_data[metadata][flowhf_profile_id]",profileId)}
  const checkoutEmail=user?.email||payload.email;
  if (checkoutEmail?.includes("@")) form.set("customer_email",checkoutEmail.trim().toLowerCase());
  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions",{method:"POST",headers:{Authorization:`Bearer ${billingEnv.STRIPE_RESTRICTED_KEY}`,"Content-Type":"application/x-www-form-urlencoded"},body:form});
  const result = await stripeResponse.json() as {url?:string;error?:{message?:string}};
  if (!stripeResponse.ok || !result.url) return Response.json({error:result.error?.message||"Checkout could not be started."},{status:502});
  return Response.json({url:result.url},{headers:{"Set-Cookie":`flowhf_session=${sessionId}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`}});
}
