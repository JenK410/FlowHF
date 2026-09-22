import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {accountRevision,validAccountRevision,accountCasStatement,accountEnvelope,createAccountSaveQueue,safeAccountReplay} from '../lib/account-revision.mjs';
import {persistedAccountState} from '../lib/account-state.mjs';
import {serverAccessFromRecords} from '../lib/billing-lifecycle.mjs';
const state=()=>({profileId:'QA-A',name:'QA synthetic',goal:'general fitness',mealPrefs:{pantry:'QA rice',manualMacros:{protein:123},savings:{keep:true}},plan:[{id:'QA-plan'}],workoutSessions:[],checkins:[],adaptationEvents:[{id:'QA-adaptation'}],legacyReview:[{unknown:true}]});
const envelope=async value=>({owner:'QA-A',state:value,revision:await accountRevision('QA-A',JSON.stringify(value))});
const queues=[];
const tick=async()=>{const deadline=Date.now()+2000;do {await new Promise(resolve=>setTimeout(resolve,1));if(!queues.some(q=>q.snapshot().running)) return;} while(Date.now()<deadline);throw new Error('Synthetic queue did not settle.');};
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
async function fixture(original=JSON.stringify(state())) {
 const db=new DatabaseSync(':memory:');
 for(const path of ['0000_wild_lorna_dane.sql','0001_square_jamie_braddock.sql','0002_flow_plus_access.sql']) db.exec(await readFile(new URL(`../drizzle/${path}`,import.meta.url),'utf8'));
 db.prepare('INSERT INTO profiles(id,auth_user_id,preferences_json) VALUES(?,?,?)').run('qa-profile','QA-A',original);
 const raw=()=>db.prepare('SELECT preferences_json FROM profiles WHERE id=?').get('qa-profile').preferences_json;
 const cas=(old,next,owner='QA-A')=>{const command=accountCasStatement('qa-profile',owner,old,next,'QA synthetic',null,'2026-09-18T12:00:00Z');return db.prepare(command.sql).all(...command.params).length;};
 const save=async(expected,next,owner='QA-A')=>{const old=raw();if(expected!==await accountRevision(owner,old)) return {status:409};if(next.profileId!==owner) return {status:403};if(!cas(old,JSON.stringify(next),owner)) return {status:409};return {status:200,...await envelope(next)};};
 return {db,raw,cas,save};
}
async function queueFixture(options={}) {
 let current=true,remote=state(),requests=[],reports=[],wait=options.wait,fail=options.fail || false;
 const queue=createAccountSaveQueue({owner:'QA-A',isCurrent:()=>current,
  transport:async(local,expected,signal)=>{requests.push({local,expected,signal});if(wait) {const saved=wait;wait=null;await saved.promise;}if(fail) throw new Error('Synthetic offline');
   if(expected!==(await envelope(remote)).revision) return {status:409,ok:false};remote=structuredClone(local);return {status:200,ok:true,json:()=>envelope(remote)};},
  refresh:async()=>envelope(remote),onStatus:event=>reports.push(event)});
 queue.hydrate(await envelope(remote));queues.push(queue);
 return {queue,requests,reports,remote:()=>remote,replace:value=>remote=value,invalidate:()=>{current=false;queue.close();},online:()=>fail=false};
}

test('01 revision N PUT succeeds against exact state N',async()=>{const f=await fixture();assert.equal((await f.save(await accountRevision('QA-A',f.raw()),{...state(),name:'QA edited'})).status,200);f.db.close();});
test('02 accepted response establishes actual new revision',async()=>{const f=await fixture(),old=await accountRevision('QA-A',f.raw()),r=await f.save(old,{...state(),name:'QA edited'});assert.notEqual(r.revision,old);assert.equal(r.revision,await accountRevision('QA-A',f.raw()));f.db.close();});
test('03 stale revision receives conflict',async()=>{const f=await fixture(),n=await accountRevision('QA-A',f.raw());await f.save(n,{...state(),name:'first'});assert.equal((await f.save(n,state())).status,409);f.db.close();});
test('04 stale write leaves server bytes unchanged',async()=>{const f=await fixture(),n=await accountRevision('QA-A',f.raw());await f.save(n,{...state(),goal:'new'});const before=f.raw();await f.save(n,state());assert.equal(f.raw(),before);f.db.close();});
test('05 wrong verified owner cannot update row',async()=>{const f=await fixture();assert.equal(f.cas(f.raw(),'{}','QA-B'),0);assert.equal(JSON.parse(f.raw()).profileId,'QA-A');f.db.close();});
test('06 body owner cannot override verified owner',async()=>{const f=await fixture();assert.equal((await f.save(await accountRevision('QA-A',f.raw()),{...state(),profileId:'QA-B'})).status,403);f.db.close();});
test('07 edit A then B saves serialized in order',async()=>{const d=deferred(),f=await queueFixture({wait:d});f.queue.enqueue({...state(),name:'A'});f.queue.enqueue({...state(),name:'B'});assert.equal(f.requests.length,1);d.resolve();await tick();await tick();assert.deepEqual(f.requests.map(r=>r.local.name),['A','B']);assert.equal(f.remote().name,'B');});
test('08 slow first completion cannot replace second intent',async()=>{const d=deferred(),f=await queueFixture({wait:d});f.queue.enqueue({...state(),name:'A'});f.queue.enqueue({...state(),name:'B'});assert.equal(f.queue.snapshot().pending.name,'B');d.resolve();await tick();await tick();assert.equal(f.queue.snapshot().base.name,'B');});
test('09 queue retains latest same-epoch intent without parallel request',async()=>{const d=deferred(),f=await queueFixture({wait:d});for(const name of ['A','B','C']) f.queue.enqueue({...state(),name});assert.equal(f.requests.length,1);assert.equal(f.queue.snapshot().pending.name,'C');d.resolve();await tick();await tick();assert.equal(f.remote().name,'C');});
test('10 logout closes queue and aborts active save',async()=>{const d=deferred(),f=await queueFixture({wait:d});f.queue.enqueue(state());f.invalidate();assert.equal(f.requests[0].signal.aborted,true);d.resolve();await tick();assert.equal(f.reports.some(r=>r.status==='saved'),false);});
test('11 A to B cannot enqueue old A operation under B',async()=>{const f=await queueFixture();f.invalidate();assert.equal(f.queue.enqueue({...state(),profileId:'QA-B'}),false);assert.equal(f.requests.length,0);});
test('12 same CID fresh epoch cannot reuse old queue',async()=>{const f=await queueFixture();f.invalidate();assert.equal(f.queue.retry(),false);assert.equal(f.queue.enqueue(state()),false);});
test('13 specialized workout CAS commits whole blob',async()=>{const f=await fixture(),old=f.raw(),next={...state(),plan:[{id:'QA-adapted'}]};assert.equal(f.cas(old,JSON.stringify(next)),1);assert.notEqual(await accountRevision('QA-A',old),await accountRevision('QA-A',f.raw()));f.db.close();});
test('14 generic save based before workout CAS conflicts',async()=>{const f=await fixture(),old=f.raw(),n=await accountRevision('QA-A',old);f.cas(old,JSON.stringify({...state(),plan:[{id:'new'}]}));assert.equal((await f.save(n,state())).status,409);f.db.close();});
test('15 workout adaptation remains intact after stale write',async()=>{const f=await fixture(),old=f.raw(),n=await accountRevision('QA-A',old);f.cas(old,JSON.stringify({...state(),plan:[{id:'protected'}]}));await f.save(n,state());assert.equal(JSON.parse(f.raw()).plan[0].id,'protected');f.db.close();});
test('16 Savings CAS blocks stale generic state',async()=>{const f=await fixture(),old=f.raw(),n=await accountRevision('QA-A',old),next={...state(),mealPrefs:{...state().mealPrefs,savings:{optimized:true}}};f.cas(old,JSON.stringify(next));assert.equal((await f.save(n,state())).status,409);assert.deepEqual(JSON.parse(f.raw()).mealPrefs.savings,{optimized:true});f.db.close();});
test('17 newer Progress records cannot be erased by stale generic save',async()=>{const f=await fixture(),old=f.raw(),n=await accountRevision('QA-A',old);f.cas(old,JSON.stringify({...state(),checkins:[{id:'QA-real-record'}]}));await f.save(n,state());assert.equal(JSON.parse(f.raw()).checkins.length,1);f.db.close();});
test('18 quarantine arrays survive conflict unchanged',async()=>{const f=await fixture(),old=f.raw(),n=await accountRevision('QA-A',old);const next={...state(),legacyReview:[{literal:'unknown retained'}]};f.cas(old,JSON.stringify(next));await f.save(n,state());assert.deepEqual(JSON.parse(f.raw()).legacyReview,next.legacyReview);f.db.close();});
test('19 conflict triggers authoritative refresh',async()=>{const f=await queueFixture();f.replace({...state(),goal:'remote'});f.queue.enqueue({...state(),name:'local'});await tick();assert.equal(f.queue.snapshot().conflict.remote.goal,'remote');});
test('20 conflict retains unsaved local edit separately',async()=>{const f=await queueFixture();f.replace({...state(),goal:'remote'});f.queue.enqueue({...state(),name:'local'});await tick();assert.equal(f.queue.snapshot().conflict.local.name,'local');assert.equal(f.remote().name,'QA synthetic');});
test('21 no automatic local wins merge',async()=>{const f=await queueFixture();f.replace({...state(),name:'remote'});f.queue.enqueue({...state(),name:'local'});await tick();assert.equal(f.remote().name,'remote');assert.equal(f.requests.length,1);});
test('22 no silent server wins discard',async()=>{const f=await queueFixture();f.replace({...state(),name:'remote'});f.queue.enqueue({...state(),name:'local'});await tick();assert.equal(f.queue.snapshot().conflict.local.name,'local');});
test('23 explicit nonconflicting primitive replay uses refreshed revision',async()=>{const f=await queueFixture();f.replace({...state(),goal:'remote'});f.queue.enqueue({...state(),name:'local'});await tick();assert.equal(f.queue.resolveSafe().goal,'remote');await tick();assert.equal(f.remote().name,'local');assert.equal(f.remote().goal,'remote');});
test('24 complex history conflict cannot be merged',()=>{assert.equal(safeAccountReplay(state(),{...state(),workoutSessions:[{id:'new'}]},state()),null);});
test('25 unresolved conflict never reports Saved',async()=>{const f=await queueFixture();f.replace({...state(),goal:'remote'});f.queue.enqueue({...state(),goal:'local'});await tick();assert.equal(f.reports.some(r=>r.status==='saved'),false);assert.equal(f.queue.retry(),false);});
test('26 null legacy import CAS succeeds once',async()=>{const f=await fixture(null);assert.equal(f.cas(null,JSON.stringify(state())),1);assert.equal(f.cas(null,'{}'),0);f.db.close();});
test('27 concurrent initializer prevents older legacy import',async()=>{const f=await fixture(null);f.cas(null,JSON.stringify({...state(),name:'first device'}));assert.equal(f.cas(null,JSON.stringify(state())),0);assert.equal(JSON.parse(f.raw()).name,'first device');f.db.close();});
test('28 state created between import read/write stays authoritative',async()=>{const f=await fixture('');const original=f.raw();f.cas(original,JSON.stringify({...state(),goal:'new device'}));assert.equal(f.cas(original,'{}'),0);f.db.close();});
test('29 completed import does not qualify for null import again',async()=>{const f=await fixture(JSON.stringify({...state(),accountImportProvenance:{source:'verified-legacy-store'}}));assert.equal(f.cas(null,'{}'),0);f.db.close();});
test('30 imported client entitlement flags are transient not authority',()=>{const result=persistedAccountState({...state(),subscriptionStatus:'active',subscriptionAccess:'qa',subscriptionTier:'owner'},{userId:'QA-A'});for(const key of ['subscriptionStatus','subscriptionAccess','subscriptionTier']) assert.equal(result[key],undefined);});
test('31 imported unknown legitimate fields remain preserved',()=>{const original={...state(),future:{unrecognized:[1,2]},legacyReview:[{future:true}]};assert.deepEqual(persistedAccountState(original,{userId:'QA-A'}).future,original.future);assert.deepEqual(persistedAccountState(original,{userId:'QA-A'}).legacyReview,original.legacyReview);});
test('32 offline transport retains pending intent',async()=>{const f=await queueFixture({fail:true});f.queue.enqueue({...state(),name:'pending'});await tick();assert.equal(f.queue.snapshot().pending.name,'pending');});
test('33 failure does not advance server revision',async()=>{const f=await queueFixture({fail:true}),n=f.queue.snapshot().revision;f.queue.enqueue({...state(),name:'pending'});await tick();assert.equal(f.queue.snapshot().revision,n);assert.equal(f.reports.some(r=>r.status==='saved'),false);});
test('34 explicit same-owner retry succeeds after recovery',async()=>{const f=await queueFixture({fail:true});f.queue.enqueue({...state(),name:'pending'});await tick();f.online();f.queue.retry();await tick();assert.equal(f.remote().name,'pending');assert.equal(f.reports.at(-1).status,'saved');});
test('35 offline retry after switch is refused',async()=>{const f=await queueFixture({fail:true});f.queue.enqueue(state());await tick();f.invalidate();f.online();assert.equal(f.queue.retry(),false);assert.equal(f.requests.length,1);});
test('36 malformed accepted response cannot mark Saved',async()=>{const reports=[],initial=await envelope(state());const q=createAccountSaveQueue({owner:'QA-A',isCurrent:()=>true,transport:async()=>({ok:true,status:200,json:async()=>({state:state(),revision:'not-server-revision'})}),refresh:async()=>initial,onStatus:r=>reports.push(r)});queues.push(q);q.hydrate(initial);q.enqueue({...state(),name:'pending'});await tick();assert.equal(q.snapshot().revision,initial.revision);assert.equal(reports.some(r=>r.status==='saved'),false);assert.ok(q.snapshot().pending);});
for(const [number,key] of [[37,'mealPrefs'],[38,'workoutSessions'],[39,'checkins'],[40,'adaptationEvents'],[41,'savings'],[43,'legacyReview'],[44,'manualTargets']]) {
 test(`${number} preference edit preserves ${key} literal state`,async()=>{const original={...state(),[key]:{syntheticLiteral:['future',number]}},f=await fixture(JSON.stringify(original));const result=await f.save(await accountRevision('QA-A',f.raw()),{...original,name:'QA edited'});assert.equal(result.status,200);assert.deepEqual(JSON.parse(f.raw())[key],original[key]);f.db.close();});
}
test('42 generic CAS does not alter billing authority tables',async()=>{const f=await fixture();f.db.prepare('INSERT INTO subscriptions(id,profile_id,billing_mode,status) VALUES(?,?,?,?)').run('QA-sub','qa-profile','test','pending');const before=JSON.stringify(f.db.prepare('SELECT * FROM subscriptions').all());await f.save(await accountRevision('QA-A',f.raw()),{...state(),name:'edited'});assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM subscriptions').all()),before);f.db.close();});
test('integration source guards wire verified owner, atomic CAS, revision hydrate, one queue and explicit conflict review',async()=>{
 const route=await readFile(new URL('../app/api/account/state/route.ts',import.meta.url),'utf8'),page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(route,/verifiedUser\(request\)/);assert.match(route,/body.expectedRevision!==await accountRevision/);assert.match(route,/writeAccount\(account.profile,account.user.id,account.profile.preferencesJson/);assert.match(route,/importStatus='stale-import-rejected'/);
 assert.doesNotMatch(route,/\.update\(profiles\)/);assert.match(page,/saveQueueRef.current\?\.hydrate\(result,/);assert.match(page,/saveQueueRef.current\?\.enqueue/);assert.match(page,/beginAccount\(null\)/);assert.match(page,/Preserved local edits/);assert.match(page,/Reapply non-conflicting preference edits/);assert.doesNotMatch(page,/hasMeaningfulSavedData\(saved\)/);
});
test('normalized local baseline can safely replay one primitive without adopting defaults as server truth',async()=>{
 const original=state(),localBasis={...original,optionalLocalDefault:''},remote={...original,goal:'remote change'};
 const q=createAccountSaveQueue({owner:'QA-A',isCurrent:()=>true,transport:async()=>({status:409,ok:false}),refresh:async()=>envelope(remote),onStatus:()=>{}});
 q.hydrate(await envelope(original),localBasis);queues.push(q);q.enqueue({...localBasis,name:'explicit local'});await tick();
 assert.equal(q.snapshot().revision,(await envelope(original)).revision);
 const replay=safeAccountReplay(q.snapshot().conflict.base,q.snapshot().conflict.local,remote);
 assert.equal(replay.name,'explicit local');assert.equal(replay.goal,'remote change');assert.equal(replay.optionalLocalDefault,undefined);
});
test('identical accepted state still drains newer queued edits',async()=>{const d=deferred(),f=await queueFixture({wait:d});f.queue.enqueue(state());f.queue.enqueue({...state(),name:'newer'});d.resolve();await tick();assert.equal(f.requests.length,2);assert.equal(f.remote().name,'newer');});
test('same-field conflict and deletion cannot silently replay',()=>{assert.equal(safeAccountReplay(state(),{...state(),name:'local'},{...state(),name:'remote'}),null);const local=state();delete local.name;assert.equal(safeAccountReplay(state(),local,state()),null);});

test('discarding a conflict adopts the authoritative remote state',async()=>{
 const owner='QA-A',base=state(),remote={...base,name:'remote'};
 const q=createAccountSaveQueue({owner,isCurrent:()=>true,
  transport:async()=>new Response(null,{status:409}),
  refresh:async()=>({owner,revision:'b'.repeat(64),state:remote}),onStatus:()=>{}});
 q.hydrate({owner,revision:'a'.repeat(64),state:base},base);
 q.enqueue({...base,name:'local'});
 await tick();
 assert.deepEqual(q.useRemote(),remote);
 assert.equal(q.snapshot().conflict,null);
 assert.equal(q.snapshot().pending,null);
 assert.deepEqual(q.snapshot().base,remote);
 assert.equal(q.snapshot().revision,'b'.repeat(64));
});
test('52 supplement08 missing/malformed revision matrix rejects through actual shared validator',async()=>{
 for(const value of [undefined,null,'',0,false,{},[],'a'.repeat(63),'a'.repeat(65),'G'.repeat(64),'A'.repeat(64),' a'.repeat(32)]) assert.equal(validAccountRevision(value),false);
 assert.equal(validAccountRevision(await accountRevision('QA-A',JSON.stringify(state()))),true);
 const route=await readFile(new URL('../app/api/account/state/route.ts',import.meta.url),'utf8');
 assert.match(route,/if\(!validAccountRevision\(body.expectedRevision\)\) return Response.json\([^\n]+status:409/);
 // Shared validator plus wiring assertion, not an authenticated PUT test.
});
test('52 supplement15 newer adaptation overlay survives stale generic PUT',async()=>{
 const f=await fixture(),old=f.raw(),n=await accountRevision('QA-A',old),next={...state(),adaptationEvents:[...state().adaptationEvents,{id:'QA-new-overlay',owner:'QA-A',temporary:true}]};
 assert.equal(f.cas(old,JSON.stringify(next)),1);const before=f.raw();
 assert.equal((await f.save(n,{...state(),name:'stale local preference'})).status,409);
 assert.equal(f.raw(),before);assert.deepEqual(JSON.parse(f.raw()).adaptationEvents,next.adaptationEvents);f.db.close();
});
test('52 supplement33 imported forged premium admin and QA preferences do not grant server entitlement',()=>{
 const imported=persistedAccountState({...state(),owner:true,admin:true,qa:true,qaPayment:true,role:'admin',accountEmail:'jenniferkolar410@gmail.com',
  user_metadata:{admin:true,role:'owner'},app_metadata:{qa:true},accessGrants:[{kind:'qa'}],subscriptions:[{status:'active'}],
  subscriptionStatus:'active',subscriptionAccess:'qa',subscriptionTier:'owner'},{userId:'QA-A',email:'qa-synthetic@example.invalid'});
 const authority=serverAccessFromRecords({profileId:'qa-profile',subscriptions:[],grants:[]});
 assert.equal(imported.profileId,'QA-A');assert.equal(imported.accountEmail,'qa-synthetic@example.invalid');
 assert.equal(imported.subscriptionAccess,undefined);assert.equal(authority.access,'free');assert.equal(authority.qaPayment,false);
 // Preference flags may remain literal but never enter the server-owned grant/subscription inputs.
});
test('52 supplement49 two actual SQLite owner rows remain isolated under stale/wrong-owner CAS',async()=>{
 const f=await fixture(),b=JSON.stringify({...state(),profileId:'QA-B',name:'QA B private',goal:'identical QA preference'});
 f.db.prepare('INSERT INTO profiles(id,auth_user_id,preferences_json) VALUES(?,?,?)').run('qa-profile-B','QA-B',b);
 const a=f.raw(),bRaw=()=>f.db.prepare('SELECT preferences_json FROM profiles WHERE id=?').get('qa-profile-B').preferences_json;
 const wrong=accountCasStatement('qa-profile-B','QA-A',b,'{}','QA wrong',null,'2026-09-18T12:00:00Z');
 assert.equal(f.db.prepare(wrong.sql).all(...wrong.params).length,0);assert.equal(bRaw(),b);assert.equal(f.raw(),a);
 const n=await accountRevision('QA-A',a);assert.notEqual(n,await accountRevision('QA-B',a));
 f.cas(a,JSON.stringify({...state(),name:'QA newer A'}));assert.equal((await f.save(n,state())).status,409);assert.equal(bRaw(),b);f.db.close();
});
