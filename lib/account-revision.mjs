// The token covers the exact stored bytes, including unknown/review state.
export async function accountRevision(owner, original) {
 if(!owner || (original!==null && typeof original!=='string')) throw new TypeError('Invalid authoritative account snapshot.');
 const bytes=new TextEncoder().encode(JSON.stringify([owner,original]));
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function validAccountRevision(value) {return typeof value==='string' && /^[a-f0-9]{64}$/.test(value);}
export function accountCasStatement(profileId,owner,original,next,displayName,email,time) {
 return {sql:'UPDATE profiles SET preferences_json=?,display_name=?,verified_email=?,updated_at=? WHERE id=? AND auth_user_id=? AND preferences_json IS ? RETURNING id',
  params:[next,displayName,email,time,profileId,owner,original]};
}
export function accountEnvelope(value,owner) {
 if(!value || value.owner!==owner || !validAccountRevision(value.revision) ||
  !Object.hasOwn(value,'state') || (value.state!==null && (typeof value.state!=='object' || Array.isArray(value.state) || value.state.profileId!==owner)))
  throw new TypeError('The server account response needs review.');
 return value;
}
const simpleFields=new Set(['name','goal','activity','experience','sessionLength','days','goalStyle','sex']);
export function safeAccountReplay(base,local,remote) {
 if(!base || !local || !remote || base.profileId!==local.profileId || remote.profileId!==local.profileId) return null;
 const keys=new Set([...Object.keys(base),...Object.keys(local)]),changes=[];
 for(const key of keys) {
  if(JSON.stringify(base[key])===JSON.stringify(local[key])) continue;
  if(!simpleFields.has(key) || !Object.hasOwn(local,key) || !['string','number','boolean'].includes(typeof local[key]) ||
   JSON.stringify(remote[key])!==JSON.stringify(base[key])) return null;
  changes.push(key);
 }
 if(!changes.length) return null;
 const result={...remote};for(const key of changes) result[key]=local[key];return result;
}

// One queue per captured CID/epoch. No completion replaces newer local state.
export function createAccountSaveQueue({owner,isCurrent,transport,refresh,onStatus}) {
 let revision=null,base=null,pending=null,running=false,closed=false,conflict=null,controller=null;
 const current=()=>!closed && isCurrent();
 const report=(status,extra={})=>{if(current()) onStatus({status,...extra});};
 async function drain() {
  if(running || conflict || !pending || !revision || !current()) return;
  running=true;controller=new AbortController();
  const local=pending;pending=null;const expected=revision,oldBase=base;let succeeded=false;
  report('saving');
  try {
   const response=await transport(local,expected,controller.signal);
   if(!current()) return;
   if(response.status===409) {
    conflict={base:oldBase,local:pending || local,remote:null,revision:null};
    report('conflict',{conflict});
    const latest=accountEnvelope(await refresh(controller.signal),owner);
    if(!current()) return;
    conflict={...conflict,local:pending || conflict.local,remote:latest.state,revision:latest.revision};
    report('conflict',{conflict});return;
   }
   if(!response.ok) throw new Error('Save unavailable.');
   const accepted=accountEnvelope(await response.json(),owner);
   if(!accepted.state) throw new TypeError('A save must return stored state.');
   if(!current()) return;
   revision=accepted.revision;base=accepted.state;succeeded=true;report(pending?'pending':'saved');
  } catch {
   if(current()) {pending=pending || local;report(conflict?'conflict':'pending',{conflict});}
  } finally {
   running=false;controller=null;
   // Network errors remain pending until an explicit retry/new edit.
  }
  if(current() && !conflict && pending && succeeded) void drain();
 }
 return {
  hydrate(envelope,localBasis){const value=accountEnvelope(envelope,owner);if(localBasis && localBasis.profileId!==owner) throw new TypeError('Local basis belongs to another account.');revision=value.revision;base=localBasis || value.state;},
  enqueue(state){if(!current() || state?.profileId!==owner) return false;pending=structuredClone(state);if(conflict) {conflict={...conflict,local:pending};report('conflict',{conflict});} else void drain();return true;},
  retry(){if(!current()) return false;if(conflict) return false;void drain();return true;},
  async reloadConflict(){if(!current() || running || !conflict) return;running=true;controller=new AbortController();try {const latest=accountEnvelope(await refresh(controller.signal),owner);if(current()) {conflict={...conflict,remote:latest.state,revision:latest.revision};report('conflict',{conflict});}} catch {report('conflict',{conflict});} finally {running=false;controller=null;}},
  useRemote(){
   if(!current() || running || !conflict?.remote || !conflict.revision) return null;
   const remote=structuredClone(conflict.remote);
   revision=conflict.revision;base=remote;pending=null;conflict=null;
   report('saved');
   return remote;
  },
  resolveSafe(){if(!current() || running || !conflict?.remote) return null;const replay=safeAccountReplay(conflict.base,conflict.local,conflict.remote);if(!replay) return null;revision=conflict.revision;base=conflict.remote;conflict=null;pending=replay;void drain();return replay;},
  close(){closed=true;controller?.abort();pending=null;},
  snapshot(){return {owner,revision,base,pending,conflict,running,closed};},
 };
}
