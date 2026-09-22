import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
test('anonymous direct adaptation API calls cannot obtain previews or confirm through client entitlement flags',async()=>{
 // Node cannot resolve the Cloudflare env module. Supply an empty binding
 // surface only: no fake account, entitlement, database, or successful payment.
 const hooks=registerHooks({resolve(specifier,context,nextResolve){
  if(specifier==='cloudflare:workers') return {url:'data:text/javascript,export const env = Object.freeze({});',shortCircuit:true};
  return nextResolve(specifier,context);
 }});
 try {
 const worker=(await import('../dist/server/index.js')).default;
 for(const action of ['preview','confirm']) {
  const response=await worker.fetch(new Request('http://localhost/api/workouts/adapt?subscriptionStatus=active',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workoutId:'foreign-workout',action,fingerprint:'a'.repeat(64),userId:'foreign-user',subscriptionAccess:'qa'})}),{ASSETS:{fetch:async()=>new Response('Not found',{status:404})}},{waitUntil(){},passThroughOnException(){}});
  assert.equal(response.status,401);assert.match(response.headers.get('cache-control'),/private, no-store/);
  const body=await response.json();assert.equal(body.code,'AUTH_REQUIRED');assert.equal(body.changes,undefined);
 }
 } finally {hooks.deregister();}
});
