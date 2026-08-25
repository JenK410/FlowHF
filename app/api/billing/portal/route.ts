import {env} from "cloudflare:workers";
import {and,eq,inArray,isNotNull} from "drizzle-orm";
import {getDb} from "../../../../db";
import {profiles,subscriptions} from "../../../../db/schema";
import {verifiedUser} from "../../../../lib/supabase-auth-server";

type BillingEnv={STRIPE_RESTRICTED_KEY?:string};
const cookieValue=(request:Request,name:string)=>request.headers.get("cookie")?.split(";").map(value=>value.trim()).find(value=>value.startsWith(`${name}=`))?.slice(name.length+1);

export async function POST(request:Request){
  const key=(env as unknown as BillingEnv).STRIPE_RESTRICTED_KEY;if(!key)return Response.json({error:"Billing management is temporarily unavailable."},{status:503});
  const user=await verifiedUser(request);let customerId:string|null=null;
  if(user){const profile=await getDb().select({id:profiles.id}).from(profiles).where(eq(profiles.authUserId,user.id)).limit(1);if(profile[0]){const row=await getDb().select({customer:subscriptions.stripeCustomerId}).from(subscriptions).where(and(eq(subscriptions.profileId,profile[0].id),inArray(subscriptions.status,["active","trialing","past_due"]),isNotNull(subscriptions.stripeCustomerId))).limit(1);customerId=row[0]?.customer||null}}
  else{const sessionId=cookieValue(request,"flowhf_session");if(sessionId){const row=await getDb().select({customer:subscriptions.stripeCustomerId}).from(subscriptions).where(and(eq(subscriptions.guestSessionId,sessionId),inArray(subscriptions.status,["active","trialing","past_due"]),isNotNull(subscriptions.stripeCustomerId))).limit(1);customerId=row[0]?.customer||null}}
  if(!customerId)return Response.json({error:"No active Stripe customer was found for this profile."},{status:404});
  const origin=new URL(request.url).origin,form=new URLSearchParams({customer:customerId,return_url:`${origin}/?billing=returned`});
  const response=await fetch("https://api.stripe.com/v1/billing_portal/sessions",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/x-www-form-urlencoded"},body:form});const result=await response.json() as {url?:string;error?:{message?:string}};
  if(!response.ok||!result.url)return Response.json({error:result.error?.message||"Billing management could not be opened."},{status:502});return Response.json({url:result.url});
}
