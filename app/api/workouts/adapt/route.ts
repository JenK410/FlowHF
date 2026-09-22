import {readBoundedText,AdmissionError} from '../../../../lib/request-admission.mjs';
import {and,eq} from 'drizzle-orm';
import {getDb} from '../../../../db';
import {profiles} from '../../../../db/schema';
import {requirePremium} from '../../../../lib/entitlement-server';
import {adaptationProfile,adaptationLocks,createWorkoutAdaptationPreview,applyWorkoutAdaptation,validateAdaptationRequest} from '../../../../lib/workout-adaptation.mjs';
import {assertSafeAccountJson} from '../../../../lib/history-preservation.mjs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
export async function POST(request:Request) {
  try {
    const entitlement=await requirePremium(request);
    if(!entitlement.ok) return entitlement.response;
    const expectedUser=request.headers.get('x-flowhf-expected-user');
    if(expectedUser && expectedUser!==entitlement.userId) return Response.json({error:'The signed-in account changed. Refresh before requesting a preview.'},{status:409,headers});
    const payload=await readBoundedText(request,2048);
    if(new TextEncoder().encode(payload).length>2048) return Response.json({error:'This request is too large.'},{status:413,headers});
    const body=validateAdaptationRequest(JSON.parse(payload)) as {workoutId:string;action:'preview'|'confirm';fingerprint?:string};
    const db=getDb();
    const rows=await db.select({id:profiles.id,preferencesJson:profiles.preferencesJson}).from(profiles).where(eq(profiles.authUserId,entitlement.userId)).limit(1);
    const original=rows[0]?.preferencesJson;
    if(!original) return Response.json({error:'Your saved plan could not be loaded. Your data has not changed.'},{status:409,headers});
    const state=JSON.parse(original);
    if(!state || typeof state!=='object' || Array.isArray(state)) throw new TypeError('Saved plan needs review.');
    const profile=adaptationProfile(state),locks=adaptationLocks(state);
    const preview=createWorkoutAdaptationPreview(state.plan || [],body.workoutId,state.workoutSessions || [],state.workoutFeedback || [],profile,locks,state.partialWorkout?.workoutId,Date.now(),state.workoutFeedbackReview || []);
    // A revision fingerprint is NOT entitlement or a bearer capability.
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(preview)));
    const fingerprint=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(body.action==='preview') return Response.json({workoutId:preview.workoutId,title:preview.proposed.title,changes:preview.changes,reason:preview.reason,fingerprint},{headers});
    if(body.fingerprint!==fingerprint) return Response.json({error:'Your plan or preferences changed. Request a fresh preview; nothing was changed.'},{status:409,headers});
    if(!preview.changes.length) return Response.json({error:preview.reason},{status:409,headers});
    const plan=applyWorkoutAdaptation(state.plan,preview,profile,locks,state.partialWorkout?.workoutId);
    const preferencesJson=assertSafeAccountJson({...state,plan});
    const changed=await db.update(profiles).set({preferencesJson,updatedAt:new Date().toISOString()}).where(and(eq(profiles.authUserId,entitlement.userId),eq(profiles.preferencesJson,original))).returning({id:profiles.id});
    if(!changed.length) return Response.json({error:'Another save finished first. Your data is preserved; request a fresh preview.'},{status:409,headers});
    return Response.json({workout:preview.proposed,message:'Confirmed changes saved to this workout only.'},{headers});
  } catch(error) {
    if(error instanceof AdmissionError)return Response.json({error:error.message},{status:error.status,headers});
    return Response.json({error:error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError ? 'This workout or its constraints need review. Your plan is unchanged.' : 'Workout adaptation is temporarily unavailable. Your plan is unchanged. Retry later.'},{status:error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError ? 400 : 503,headers});
  }
}
