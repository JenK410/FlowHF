import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeAccountFrame,createAccountFrameGuard,ownedAccountWrite,requestIdentityMatches,createMediaURLPool} from '../lib/account-frame.mjs';
import {persistedAccountState} from '../lib/account-state.mjs';
const sampleGoal='Rebuild my right hip, improve hip balance, build my back, and create more waist definition.';
const profile=id=>({profileId:id,goal:sampleGoal,completed:8,onboarded:true,onboardingCompleted:true,onboardingStep:20,plan:[{id:`${id}-plan`,title:'My legitimate saved workout',exercises:[]}],checkins:[]});

test('prototype-looking answers never erase real completion or plans on normalization and owned roundtrip',()=>{
 for(const completed of [0,8]) {
  const original={...profile('A'),completed};
  const normal=normalizeAccountFrame(original);
  assert.equal(normal.onboardingCompleted,true);assert.deepEqual(normal.plan,original.plan);
  const stored=persistedAccountState(normal,{userId:'A'});
  const refreshed=normalizeAccountFrame(JSON.parse(JSON.stringify(stored)));
  assert.equal(refreshed.onboarded,true);assert.deepEqual(refreshed.plan,original.plan);
  assert.equal(refreshed.completed,0);assert.equal(refreshed.minutes,0);
 }
});
test('interrupted onboarding retains exact answers and step without adopting defaults or another owner',()=>{
 const first=normalizeAccountFrame({...profile('A'),onboarded:false,onboardingCompleted:false,onboardingStep:12,goal:'My own goal',mealPrefs:{pantry:'rice',allergies:'peanut'}},{goal:'seed',plan:[{id:'seed'}]});
 assert.equal(first.onboardingStep,12);assert.equal(first.onboarded,false);assert.equal(first.goal,'My own goal');
 const second=normalizeAccountFrame(profile('B'));
 assert.equal(second.profileId,'B');assert.equal(second.mealPrefs,undefined);assert.equal(second.plan[0].id,'B-plan');
 assert.deepEqual(first.mealPrefs,{pantry:'rice',allergies:'peanut'});
});
test('invalid saved root or unsupported plan format remains an explicit load error, never empty defaults',()=>{
 for(const value of [null,undefined,[],false,'stored text',{plan:{futureFormat:true}}])
  assert.throws(()=>normalizeAccountFrame(value),TypeError);
});
test('late A snapshot and functional callbacks after logout/login B cannot render or produce an owned write',async()=>{
 const guard=createAccountFrameGuard(),a=profile('A'),aToken=guard.begin('A');
 assert.equal(guard.hydrate(aToken,a),true);
 let resolve;const deferred=new Promise(done=>{resolve=done;});
 const callback=deferred.then(()=>guard.update(aToken,current,{...a,goal:'Late A'}));
 guard.begin(null);const bToken=guard.begin('B');let current=profile('B');guard.hydrate(bToken,current);
 resolve();assert.equal(await callback,current);
 assert.equal(guard.update(aToken,current,c=>({...c,goal:'Late functional A'})),current);
 assert.equal(guard.owns(bToken,a),false);assert.equal(ownedAccountWrite(guard,bToken,a,{id:'B'}),null);
 assert.equal(ownedAccountWrite(guard,aToken,a,{id:'A'}),null);
 const calls=[];const write=ownedAccountWrite(guard,bToken,a,{id:'B'});if(write) calls.push(write);
 assert.equal(calls.length,0);assert.equal(current.plan[0].id,'B-plan');
 assert.equal(ownedAccountWrite(guard,bToken,current,{id:'B'}).profileId,'B');
});
test('same owner refresh preserves legitimate answers while invalidating old epoch results',()=>{
 const guard=createAccountFrameGuard(),a=profile('A'),old=guard.begin('A');guard.hydrate(old,a);
 const refreshed=guard.begin('A');assert.equal(guard.owns(refreshed,a),false);
 assert.equal(guard.hydrate(old,a),false);assert.equal(guard.hydrate(refreshed,a),true);
 assert.equal(guard.update(old,a,()=>{throw new Error('stale callback executed');}),a);
 const next=guard.update(refreshed,a,c=>({...c,goal:'Changed explicitly'}));
 assert.equal(next.goal,'Changed explicitly');assert.deepEqual(next.plan,a.plan);
});
test('wrong owner update and hydration fail closed even with client QA or paid flags',()=>{
 const guard=createAccountFrameGuard(),token=guard.begin('B'),a={...profile('A'),subscriptionAccess:'qa',subscriptionStatus:'active'};
 assert.equal(guard.hydrate(token,a),false);assert.equal(ownedAccountWrite(guard,token,a,{id:'B'}),null);
 const b=profile('B');guard.hydrate(token,b);assert.equal(guard.update(token,b,a),b);
 assert.equal(ownedAccountWrite(guard,token,b,{id:'A'}),null);
});
test('root binds every child setter centrally and rejects wrong-owner autosave without demo equality heuristics',async()=>{
 const page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(page,/frameRef\.current\.update\(renderFrame,current,action\)/);
 assert.match(page,/ownedAccountWrite\(frameRef\.current,saveFrame,data,authUser\)/);
 assert.doesNotMatch(page,/wasBundledDemo|const isDemo|value\.goal === demoInitial\.goal/);
 assert.match(page,/data\.profileId!==authUser\.id/);
});
test('delayed hydration after switching cannot activate the old account or overwrite the active frame',async()=>{
 const guard=createAccountFrameGuard(),a=guard.begin('A');let resolve;
 const pending=new Promise(done=>{resolve=done;}).then(()=>guard.hydrate(a,profile('A')));
 const b=guard.begin('B');guard.hydrate(b,profile('B'));resolve();assert.equal(await pending,false);
 assert.equal(guard.owns(b,profile('B')),true);assert.equal(guard.owns(b,profile('A')),false);
});
test('logout alone invalidates pending requests, renders and timers without deleting server snapshots',()=>{
 const guard=createAccountFrameGuard(),state=profile('A'),token=guard.begin('A');guard.hydrate(token,state);
 const stored=JSON.stringify(state);guard.begin(null);
 assert.equal(guard.matches(token),false);assert.equal(guard.owns(token,state),false);
 assert.equal(ownedAccountWrite(guard,token,state,{id:'A'}),null);
 assert.equal(JSON.stringify(state),stored);
});
test('identical answers across isolated owners never create shared references or borrowed data',()=>{
 const a=profile('A'),b=profile('B'),normalizedA=normalizeAccountFrame(a),normalizedB=normalizeAccountFrame(b);
 assert.equal(normalizedA.goal,normalizedB.goal);
 const guard=createAccountFrameGuard(),token=guard.begin('B');guard.hydrate(token,normalizedB);
 assert.equal(guard.update(token,normalizedB,normalizedA),normalizedB);
 assert.equal(normalizedA.plan[0].id,'A-plan');assert.equal(normalizedB.plan[0].id,'B-plan');
});
test('unknown client provenance flags do not erase customer data or persist subscription authority',()=>{
 const input={...profile('A'),isDemo:true,seeded:true,owner:true,user_metadata:{admin:true},subscriptionStatus:'active',subscriptionAccess:'qa'};
 const normal=normalizeAccountFrame(input);assert.equal(normal.onboardingCompleted,true);assert.deepEqual(normal.plan,input.plan);
 const saved=persistedAccountState(normal,{userId:'A'});assert.equal(saved.subscriptionStatus,undefined);assert.equal(saved.subscriptionAccess,undefined);
});
test('normalization preserves unrelated legitimate preferences and does not mutate source answers',()=>{
 const input={...profile('A'),mealPrefs:{customMacros:true,protein:123,pantry:'rice',favoriteStores:['Fake QA Store']},futurePreference:{custom:true},goalWeight:null};
 const before=JSON.stringify(input),normal=normalizeAccountFrame(input);
 assert.equal(JSON.stringify(input),before);assert.deepEqual(normal.mealPrefs,input.mealPrefs);
 assert.deepEqual(normal.futurePreference,input.futurePreference);assert.equal(normal.goalWeight,null);
});
test('initial and refreshed network token identities must match captured account, never act as authority',()=>{
 for(const [expected,actual,result] of [['A','A',true],['A','B',false],['A',undefined,false],['A',null,false],['B','B',true],['B','A',false]])
  assert.equal(requestIdentityMatches(expected,actual),result);
 // Legacy callers without a hint still rely on verified server authorization.
 assert.equal(requestIdentityMatches(null,'A'),true);
});
test('owned media URLs are revoked on session cleanup and old uploads cannot allocate after close',()=>{
 const revoked=[],pool=createMediaURLPool(file=>`blob:qa-${file}`,url=>revoked.push(url));
 assert.equal(pool.create('one'),'blob:qa-one');pool.create('two');pool.close();pool.close();
 assert.deepEqual(revoked,['blob:qa-one','blob:qa-two']);assert.throws(()=>pool.create('late'));
 assert.equal(revoked.includes('https://creator.example/legitimate-video'),false);
});
test('server CID hint and body mismatch reject rather than resolve ownership; transient children remount',async()=>{
 const route=await readFile(new URL('../app/api/account/state/route.ts',import.meta.url),'utf8'),page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(route,/verifiedUser\(request\)/);assert.match(route,/expectedUser!==user.id/);
 assert.match(route,/body.state.profileId!==account.user.id/);assert.match(route,/status:409,headers:noStore/);
 assert.match(page,/key=\{`\$\{renderFrame.owner\}:\$\{renderFrame.epoch\}`\}/);
 assert.match(page,/requestIdentityMatches\(expectedUser,refreshed.data.session\?\.user.id\)/);
 assert.match(page,/headers.set\('x-flowhf-expected-user',data.profileId/);
});
