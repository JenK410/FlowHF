import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
test('built savings API rejects anonymous preview/confirmation and supplied owner/paid flags before database work',async()=>{
  const hooks=registerHooks({resolve(specifier,context,nextResolve){if(specifier==='cloudflare:workers') return {url:'data:text/javascript,export const env = Object.freeze({});',shortCircuit:true};return nextResolve(specifier,context);}});
  try {
    const worker=(await import('../dist/server/index.js')).default;
    for(const action of ['preview','confirm']) {
      const response=await worker.fetch(new Request('http://localhost/api/meals/optimize?subscriptionStatus=active',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,fingerprint:'a'.repeat(64),userId:'other',subscriptionAccess:'qa'})}),{ASSETS:{fetch:async()=>new Response('Not found',{status:404})}},{waitUntil(){},passThroughOnException(){}});
      assert.equal(response.status,401);assert.match(response.headers.get('cache-control'),/private, no-store/);assert.equal((await response.json()).code,'AUTH_REQUIRED');
    }
  } finally {hooks.deregister();}
});
