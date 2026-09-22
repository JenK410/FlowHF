import {readBoundedText,AdmissionError} from '../../../../lib/request-admission.mjs';
import {and,eq} from 'drizzle-orm';
import {getDb} from '../../../../db';
import {profiles} from '../../../../db/schema';
import {requirePremium} from '../../../../lib/entitlement-server';
import {previewAccountMealSavings,applyAccountMealSavings} from '../../../../lib/meal-savings-account.mjs';
import {assertSafeAccountJson} from '../../../../lib/history-preservation.mjs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
export async function POST(request:Request) {
  try {
    const access=await requirePremium(request);
    if(!access.ok) return access.response;
    const expected=request.headers.get('x-flowhf-expected-user');
    if(expected && expected!==access.userId) return Response.json({error:'The signed-in account changed. Refresh before optimizing.'},{status:409,headers});
    const payload=await readBoundedText(request,2048);
    if(new TextEncoder().encode(payload).length>2048) return Response.json({error:'This request is too large.'},{status:413,headers});
    const body=JSON.parse(payload) as {action?:string;fingerprint?:string};
    if(!body || Array.isArray(body) || Object.keys(body).some(key=>!['action','fingerprint'].includes(key)) ||
      !['preview','confirm'].includes(body.action || '') ||
      (body.action==='confirm' && (typeof body.fingerprint!=='string' || !/^[a-f0-9]{64}$/.test(body.fingerprint))))
      throw new TypeError('Invalid optimization request.');
    const db=getDb();
    const rows=await db.select({preferencesJson:profiles.preferencesJson}).from(profiles).where(eq(profiles.authUserId,access.userId)).limit(1);
    const original=rows[0]?.preferencesJson;
    if(!original) return Response.json({error:'Save your meal preferences and schedule before requesting optimization.'},{status:409,headers});
    const state=JSON.parse(original),{preview}=previewAccountMealSavings(state,access.userId);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(original+'\n'+JSON.stringify(preview)));
    const fingerprint=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(body.action==='preview') return Response.json({preview,fingerprint},{headers});
    if(body.fingerprint!==fingerprint) return Response.json({error:'Your saved information changed. Review a new preview; nothing was changed.'},{status:409,headers});
    if(preview.noOp) return Response.json({error:'No supported meal change is available. Your plan is unchanged.'},{status:409,headers});
    const updated=applyAccountMealSavings(state,access.userId,preview);
    const preferencesJson=assertSafeAccountJson(updated);
    const changed=await db.update(profiles).set({preferencesJson,updatedAt:new Date().toISOString()}).where(and(eq(profiles.authUserId,access.userId),eq(profiles.preferencesJson,original))).returning({id:profiles.id});
    if(!changed.length) return Response.json({error:'Another save finished first. Your data is preserved; request a fresh preview.'},{status:409,headers});
    return Response.json({mealPrefs:updated.mealPrefs,message:'Confirmed meal changes saved. Pantry, leftovers and purchase checkmarks were not depleted or reset.'},{headers});
  } catch(error) {
    if(error instanceof AdmissionError)return Response.json({error:error.message},{status:error.status,headers});
    const invalid=error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError;
    return Response.json({error:invalid ? 'Your saved meal sources or constraints need review. Nothing was changed.' : 'Meal optimization is temporarily unavailable. Your plan is unchanged; retry later.'},{status:invalid ? 400 : 503,headers});
  }
}
