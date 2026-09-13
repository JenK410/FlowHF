import {env} from "cloudflare:workers";
import {and,eq,inArray,isNotNull} from "drizzle-orm";
import {getDb} from "../../../../db";
import {profiles,subscriptions} from "../../../../db/schema";
import {verifiedUser} from "../../../../lib/supabase-auth-server";

type BillingEnv={STRIPE_RESTRICTED_KEY?:string;STRIPE_TEST_RESTRICTED_KEY?:string};
export async function POST(request:Request){
  const billingEnv=env as unknown as BillingEnv;
  const user=await verifiedUser(request);if(!user)return Response.json({error:"Sign in to manage billing."},{status:401});let customerId:string|null=null;let billingMode="live";
  if(user){const profile=await getDb().select({id:profiles.id}).from(profiles).where(eq(profiles.authUserId,user.id)).limit(1);if(profile[0]){const row=await getDb().select({customer:subscriptions.stripeCustomerId,billingMode:subscriptions.billingMode}).from(subscriptions).where(and(eq(subscriptions.profileId,profile[0].id),inArray(subscriptions.status,["active","trialing","past_due"]),isNotNull(subscriptions.stripeCustomerId))).limit(1);customerId=row[0]?.customer||null;billingMode=row[0]?.billingMode||"live"}}
  if(!customerId)return Response.json({error:"No active Stripe customer was found for this profile."},{status:404});
  const key=billingMode==="test"?billingEnv.STRIPE_TEST_RESTRICTED_KEY:billingEnv.STRIPE_RESTRICTED_KEY;if(!key)return Response.json({error:"Billing management is temporarily unavailable."},{status:503});
  const origin=new URL(request.url).origin,form=new URLSearchParams({customer:customerId,return_url:`${origin}/?billing=returned`});
  const response=await fetch("https://api.stripe.com/v1/billing_portal/sessions",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/x-www-form-urlencoded"},body:form});const result=await response.json() as {url?:string;error?:{message?:string}};
  if(!response.ok||!result.url)return Response.json({error:result.error?.message||"Billing management could not be opened."},{status:502});return Response.json({url:result.url});
}
