import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {PRODUCT_EVENT_NAMES,validateProductEvent,stripeLifecycleEvents,analyticsInsertStatement} from '../lib/product-analytics.mjs';

const now=Date.parse('2026-10-02T12:00:00.000Z');
const input=(changes={})=>({id:'event:qa-safe-1234',name:'landing_viewed',anonymousId:'visitor:qa-safe-1234',appVersion:'flowhf-web-130',occurredAt:new Date(now).toISOString(),acquisitionSource:'qa_source',campaign:'qa_campaign',deviceClass:'mobile',metadata:{screen:'welcome'},...changes});

test('product analytics accepts only the launch-gate event vocabulary',()=>{
 assert.equal(PRODUCT_EVENT_NAMES.length,21);
 for(const name of PRODUCT_EVENT_NAMES) assert.equal(validateProductEvent(input({name}),now).name,name);
 for(const name of ['weight_entered','health_note_saved','recipe_text','admin_bypass']) assert.throws(()=>validateProductEvent(input({name}),now),/Unknown product event/);
});

test('analytics strips private or unapproved metadata rather than collecting health answers',()=>{
 const event=validateProductEvent(input({metadata:{screen:'progress',sequence:2,weight:190,health:'private',notes:'private',meal:'private'}}),now);
 assert.deepEqual(event.metadata,{screen:'progress',sequence:2});
 assert.equal(JSON.stringify(event).includes('private'),false);
 assert.equal(JSON.stringify(event).includes('190'),false);
});

test('analytics rejects malformed identifiers and stale or future timestamps',()=>{
 for(const changes of [{id:'bad value'},{anonymousId:''},{appVersion:'bad value'},{occurredAt:new Date(now-31*86400000).toISOString()},{occurredAt:new Date(now+300001).toISOString()}]) assert.throws(()=>validateProductEvent(input(changes),now),/Invalid product event/);
});

test('Stripe lifecycle maps only authoritative provider transitions to revenue events',()=>{
 const trial={status:'trialing'},active={status:'active'};
 assert.deepEqual(stripeLifecycleEvents({type:'customer.subscription.created'},trial,null),['trial_started']);
 assert.deepEqual(stripeLifecycleEvents({type:'invoice.paid'},active,trial),['invoice_paid','trial_converted']);
 assert.deepEqual(stripeLifecycleEvents({type:'invoice.payment_failed'},active,active),['invoice_payment_failed']);
 assert.deepEqual(stripeLifecycleEvents({type:'customer.subscription.deleted'},{status:'canceled'},active),['cancellation_completed','subscription_ended']);
 assert.deepEqual(stripeLifecycleEvents({type:'checkout.session.completed'},active,null),[]);
});

test('analytics insert is idempotent and preserves account ownership',async()=>{
 const db=new DatabaseSync(':memory:');
 try {
  db.exec('PRAGMA foreign_keys=ON');
  for(const path of ['0000_wild_lorna_dane.sql','0001_square_jamie_braddock.sql','0002_flow_plus_access.sql','0004_subscription_cancellation_state.sql','0005_subscription_cancel_at.sql','0006_product_analytics.sql']) db.exec(await readFile(new URL(`../drizzle/${path}`,import.meta.url),'utf8'));
  db.prepare('INSERT INTO profiles (id,auth_user_id,preferences_json) VALUES (?,?,?)').run('profile_A','user_A','{}');
  const statement=analyticsInsertStatement({id:'analytics:evt_A:invoice_paid',name:'invoice_paid',profileId:'profile_A',environment:'production',appVersion:'stripe-webhook-v1',occurredAt:new Date(now).toISOString()});
  assert.equal(db.prepare(statement.sql).run(...statement.params).changes,1);
  assert.equal(db.prepare(statement.sql).run(...statement.params).changes,0);
  assert.deepEqual({...db.prepare('SELECT name,profile_id,environment FROM product_events').get()},{name:'invoice_paid',profile_id:'profile_A',environment:'production'});
 } finally {db.close();}
});

test('analytics migration is additive and indexed without destructive account operations',async()=>{
 const sql=await readFile(new URL('../drizzle/0006_product_analytics.sql',import.meta.url),'utf8');
 assert.match(sql,/CREATE TABLE `product_events`/);
 assert.match(sql,/product_events_profile_time_idx/);
 assert.doesNotMatch(sql,/\b(DROP TABLE|DROP INDEX|DELETE FROM|UPDATE [A-Za-z_])\b/i);
});

test('client instrumentation covers the customer journey without private payload fields',async()=>{
 const source=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
 for(const name of ['landing_viewed','pricing_viewed','signup_started','signup_completed','onboarding_started','onboarding_completed','plan_generated','checkout_started','workout_started','workout_completed','second_workout_completed','adjust_my_day_used','checkin_completed','feedback_submitted']) assert.match(source,new RegExp(`trackProductEvent\\([\\s\\S]{0,40}[\"']${name}[\"']`));
 assert.doesNotMatch(source,/trackProductEvent\([^\n]*(weight|health|meal contents|notes)/i);
});

test('analytics and owner report enforce verified identity and exclude owner/QA traffic',async()=>{
 const endpoint=await readFile(new URL('../app/api/analytics/event/route.ts',import.meta.url),'utf8');
 const report=await readFile(new URL('../app/api/admin/funnel/route.ts',import.meta.url),'utf8');
 assert.match(endpoint,/verifiedUser\(request\)/);
 assert.match(endpoint,/isFlowHFOwner\(user\)/);
 assert.match(endpoint,/grant\.kind==='qa'/);
 assert.match(endpoint,/delete\(productEvents\)/);
 assert.doesNotMatch(endpoint,/input\.(profileId|userId)|event\.(profileId|userId)/);
 assert.match(report,/isFlowHFOwner\(user\)/);
 assert.match(report,/identity_map/);
 assert.match(report,/e\.campaign = \?/);
 assert.match(report,/billing_mode='live'/);
});
