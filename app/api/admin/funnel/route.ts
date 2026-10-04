import {env} from 'cloudflare:workers';
import {PRODUCT_EVENT_NAMES} from '../../../../lib/product-analytics.mjs';
import {isFlowHFOwner,verifiedUser} from '../../../../lib/supabase-auth-server';

const headers={'cache-control':'private, no-store'};
const isoDay=(value:string|null,fallback:string)=>value&&/^\d{4}-\d{2}-\d{2}$/.test(value)?`${value}T00:00:00.000Z`:fallback;
export async function GET(request:Request) {
 try {
  const user=await verifiedUser(request);
  if(!isFlowHFOwner(user)) return Response.json({error:'Administrator access required.'},{status:403,headers});
  if(!env.DB) throw new Error('Analytics storage unavailable');
  const url=new URL(request.url),now=new Date(),from=isoDay(url.searchParams.get('from'),new Date(now.getTime()-30*86400000).toISOString());
  const to=isoDay(url.searchParams.get('to'),now.toISOString()),token=(value:string|null,max:number)=>value&&/^[A-Za-z0-9:_-]+$/.test(value)?value.slice(0,max):'';
  const source=token(url.searchParams.get('source'),100),campaign=token(url.searchParams.get('campaign'),120);
  const sourceSql=source?' AND e.acquisition_source = ?':'',campaignSql=campaign?' AND e.campaign = ?':'',params=[from,to,...(source?[source]:[]),...(campaign?[campaign]:[])];
  const identityCte=`WITH identity_map AS (SELECT anonymous_id, MAX(profile_id) AS profile_id FROM product_events WHERE profile_id IS NOT NULL GROUP BY anonymous_id), scoped AS (SELECT e.*, COALESCE(e.profile_id,m.profile_id,e.anonymous_id) AS person_key FROM product_events e LEFT JOIN identity_map m ON m.anonymous_id=e.anonymous_id WHERE e.occurred_at >= ? AND e.occurred_at <= ?${sourceSql}${campaignSql})`;
  const rows=await env.DB.prepare(`${identityCte} SELECT name, COUNT(*) AS events, COUNT(DISTINCT person_key) AS people FROM scoped GROUP BY name`).bind(...params).all();
  const counts=Object.fromEntries(PRODUCT_EVENT_NAMES.map(name=>[name,{events:0,people:0}]));
  for(const row of rows.results as {name:string;events:number;people:number}[]) if(counts[row.name]) counts[row.name]={events:Number(row.events)||0,people:Number(row.people)||0};
  const active=await env.DB.prepare(`SELECT COUNT(DISTINCT s.profile_id) AS people FROM subscriptions s JOIN profiles p ON p.id=s.profile_id LEFT JOIN access_grants g ON g.profile_id=s.profile_id WHERE s.billing_mode='live' AND s.status IN ('active','trialing') AND p.verified_email <> 'jenniferkolar410@gmail.com' AND g.id IS NULL`).first<{people:number}>();
  const unique=await env.DB.prepare(`${identityCte} SELECT COUNT(DISTINCT person_key) AS people FROM scoped`).bind(...params).first<{people:number}>();
  const people=(name:string)=>counts[name]?.people||0,rate=(fromName:string,toName:string)=>people(fromName)?Math.round(1000*people(toName)/people(fromName))/10:null;
  const activeSubscribers=Number(active?.people)||0;
  return Response.json({range:{from,to,source:source||null,campaign:campaign||null},uniquePeople:Number(unique?.people)||0,counts,conversion:{visitorToSignup:rate('landing_viewed','signup_completed'),signupToTrial:rate('signup_completed','trial_started'),onboardingToPlan:rate('onboarding_completed','plan_generated'),planToWorkout:rate('plan_generated','workout_completed'),firstToSecondWorkout:rate('workout_completed','second_workout_completed'),trialToPaid:rate('trial_started','trial_converted')},economics:{activeSubscribers,modeledMrr:Math.round(activeSubscribers*1111)/100,priceMonthly:11.11,basis:'Modeled from verified live active/trialing subscription count; collected revenue, refunds, taxes, fees, and variable costs require provider/accounting reconciliation.'}},{headers});
 } catch {
  return Response.json({error:'The funnel report is temporarily unavailable.'},{status:503,headers});
 }
}
