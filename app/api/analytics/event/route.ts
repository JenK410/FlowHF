import {eq} from 'drizzle-orm';
import {getDb} from '../../../../db';
import {accessGrants,productEvents,profiles} from '../../../../db/schema';
import {readBoundedText,qualifiedJson} from '../../../../lib/request-admission.mjs';
import {validateProductEvent} from '../../../../lib/product-analytics.mjs';
import {isFlowHFOwner,verifiedUser} from '../../../../lib/supabase-auth-server';

const headers={'cache-control':'private, no-store'};
export async function POST(request:Request) {
 try {
  const event=validateProductEvent(qualifiedJson(await readBoundedText(request,8192)));
  const user=await verifiedUser(request),db=getDb();let profileId:null|string=null;
  if(user) {
   const profile=(await db.select({id:profiles.id}).from(profiles).where(eq(profiles.authUserId,user.id)).limit(1))[0];
   profileId=profile?.id||null;
   if(isFlowHFOwner(user)) {
    await db.delete(productEvents).where(eq(productEvents.anonymousId,event.anonymousId));
    return Response.json({accepted:true,excluded:'owner'},{headers});
   }
   if(profileId) {
    const grants=await db.select({kind:accessGrants.kind}).from(accessGrants).where(eq(accessGrants.profileId,profileId));
    if(grants.some(grant=>grant.kind==='qa'||grant.kind==='qa_payment')) {
     await db.delete(productEvents).where(eq(productEvents.anonymousId,event.anonymousId));
     return Response.json({accepted:true,excluded:'qa'},{headers});
    }
   }
  }
  await db.insert(productEvents).values({id:event.id,name:event.name,anonymousId:event.anonymousId,profileId,environment:'production',acquisitionSource:event.acquisitionSource,campaign:event.campaign,deviceClass:event.deviceClass,appVersion:event.appVersion,metadataJson:event.metadata?JSON.stringify(event.metadata):null,occurredAt:event.occurredAt}).onConflictDoNothing({target:productEvents.id});
  return Response.json({accepted:true},{headers});
 } catch(error) {
  if(error instanceof TypeError) return Response.json({error:error.message},{status:400,headers});
  return Response.json({error:'Analytics is temporarily unavailable. FlowHF remains usable.'},{status:503,headers});
 }
}
