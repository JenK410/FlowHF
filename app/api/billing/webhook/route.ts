import {env} from "cloudflare:workers";
import {eq} from "drizzle-orm";
import {getDb} from "../../../../db";
import {guestSessions,subscriptions} from "../../../../db/schema";

type WebhookEnv={STRIPE_WEBHOOK_SECRET?:string};
const bytesToHex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
const safeEqual=(a:string,b:string)=>{if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0};
async function verify(raw:string,header:string,secret:string){const values:Record<string,string>={};for(const part of header.split(",")){const [key,value]=part.split("=",2);if(key&&value)values[key]=value}if(!values.t||!values.v1||Math.abs(Date.now()/1000-Number(values.t))>300)return false;const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return safeEqual(bytesToHex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`${values.t}.${raw}`))),values.v1)}

export async function POST(request:Request){
  const secret=(env as unknown as WebhookEnv).STRIPE_WEBHOOK_SECRET;if(!secret)return new Response("Webhook not configured",{status:503});
  const raw=await request.text();if(!await verify(raw,request.headers.get("stripe-signature")||"",secret))return new Response("Invalid signature",{status:400});
  const event=JSON.parse(raw) as {id:string;type:string;data:{object:Record<string,unknown>}};const object=event.data.object as Record<string,any>;const sessionId=object.metadata?.flowhf_session_id||object.client_reference_id;const profileId=object.metadata?.flowhf_profile_id;if(!sessionId&&!profileId)return Response.json({received:true});const db=getDb();
  if(event.type==="checkout.session.completed"){const subscriptionId=typeof object.subscription==="string"?object.subscription:null,guestId=profileId?null:(sessionId||null);if(guestId)await db.insert(guestSessions).values({id:guestId,expiresAt:new Date(Date.now()+2592000000).toISOString()}).onConflictDoNothing();await db.insert(subscriptions).values({id:event.id,profileId:profileId||null,guestSessionId:guestId,stripeCustomerId:typeof object.customer==="string"?object.customer:null,stripeSubscriptionId:subscriptionId,status:object.payment_status==="paid"?"active":"pending"}).onConflictDoUpdate({target:subscriptions.id,set:{profileId:profileId||null,guestSessionId:guestId,status:object.payment_status==="paid"?"active":"pending",updatedAt:new Date().toISOString()}})}
  else if(event.type.startsWith("customer.subscription.")){const stripeSubscriptionId=String(object.id||"");const periodEnd=object.current_period_end?new Date(Number(object.current_period_end)*1000).toISOString():null;const existing=await db.select({id:subscriptions.id}).from(subscriptions).where(eq(subscriptions.stripeSubscriptionId,stripeSubscriptionId)).limit(1);if(existing[0])await db.update(subscriptions).set({profileId:profileId||undefined,status:String(object.status||"none"),currentPeriodEnd:periodEnd,updatedAt:new Date().toISOString()}).where(eq(subscriptions.id,existing[0].id));else await db.insert(subscriptions).values({id:event.id,profileId:profileId||null,guestSessionId:sessionId||null,stripeSubscriptionId,status:String(object.status||"none"),currentPeriodEnd:periodEnd})}
  return Response.json({received:true});
}
