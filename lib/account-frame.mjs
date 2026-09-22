import {preserveWorkoutHistory,preserveCheckinHistory,preserveWorkoutFeedback} from './history-preservation.mjs';

// Answer contents are never evidence of demo provenance or account ownership.
export function normalizeAccountFrame(value,defaults={}) {
 if(!value || typeof value!=='object' || Array.isArray(value))
  throw new TypeError('Saved account data needs review; it is not an empty account.');
 if(value.plan!=null && !Array.isArray(value.plan))
  throw new TypeError('Saved plan format needs review; it must not be replaced with defaults.');
 const history=preserveWorkoutHistory(value.workoutSessions,value.workoutHistoryReview || []);
 const checkins=preserveCheckinHistory(value.checkins,value.checkinHistoryReview || []);
 const feedback=preserveWorkoutFeedback(value.workoutFeedback,value.workoutFeedbackReview || [],history.records);
 const completed=value.onboardingCompleted===true || value.onboarded===true;
 return {...defaults,...value,onboarded:completed,onboardingCompleted:completed,
  onboardingStep:Math.min(20,Math.max(1,Number(value.onboardingStep)||1)),plan:value.plan || [],
  completed:history.records.length,minutes:Math.round(history.records.reduce((sum,s)=>sum+s.activeSeconds,0)/60),
  workoutSessions:history.records,workoutHistoryReview:history.review,
  checkins:checkins.records,checkinHistoryReview:checkins.review,
  workoutFeedback:feedback.records,workoutFeedbackReview:feedback.review,streak:0};
}

export function createAccountFrameGuard() {
 let owner=null,epoch=0,ready=false;
 const snapshot=()=>({owner,epoch});
 const matches=token=>!!token && token.owner===owner && token.epoch===epoch;
 return {
  snapshot,matches,
  begin(userId){owner=userId || null;epoch++;ready=false;return snapshot();},
  hydrate(token,state){if(!matches(token) || (owner && state?.profileId!==owner)) return false;ready=true;return true;},
  owns(token,state){return matches(token) && ready && !!owner && state?.profileId===owner;},
  update(token,current,action){
   if(!this.owns(token,current)) return current;
   const next=typeof action==='function' ? action(current) : action;
   return this.owns(token,next) ? next : current;
  },
 };
}

export function ownedAccountWrite(guard,token,state,user) {
 if(!user?.id || state?.profileId!==user.id || !guard.owns(token,state)) return null;
 return {...state,onboarded:state.onboardingCompleted===true || state.onboarded===true,
  onboardingCompleted:state.onboardingCompleted===true || state.onboarded===true,accountCreated:true};
}

export function requestIdentityMatches(expectedUser,sessionUserId) {
 return !expectedUser || expectedUser===sessionUserId;
}

export function createMediaURLPool(create,revoke) {
 const owned=new Set();let closed=false;
 return {
  create(file){if(closed) throw new Error('This upload session has ended.');const url=create(file);owned.add(url);return url;},
  close(){if(closed) return;closed=true;for(const url of owned) revoke(url);owned.clear();},
 };
}
