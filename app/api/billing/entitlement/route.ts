import {and, eq, inArray} from "drizzle-orm";
import {getDb} from "../../../../db";
import {profiles, subscriptions} from "../../../../db/schema";
import {isFlowHFOwner, verifiedUser} from "../../../../lib/supabase-auth-server";

const cookieValue = (request:Request, name:string) => request.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(`${name}=`))?.slice(name.length+1);

export async function GET(request:Request) {
  const user=await verifiedUser(request);
  if(isFlowHFOwner(user)) return Response.json({active:true,status:"owner",tier:"all"});
  if(user){
    const profile=await getDb().select({id:profiles.id}).from(profiles).where(eq(profiles.authUserId,user.id)).limit(1);
    if(profile[0]){
      const rows=await getDb().select({status:subscriptions.status,currentPeriodEnd:subscriptions.currentPeriodEnd}).from(subscriptions).where(and(eq(subscriptions.profileId,profile[0].id),inArray(subscriptions.status,["active","trialing"]))).limit(1);
      return Response.json({active:rows.length>0,status:rows[0]?.status||"none",currentPeriodEnd:rows[0]?.currentPeriodEnd||null});
    }
  }
  const sessionId=cookieValue(request,"flowhf_session");
  if(!sessionId) return Response.json({active:false,status:"none"});
  const rows=await getDb().select({status:subscriptions.status,currentPeriodEnd:subscriptions.currentPeriodEnd}).from(subscriptions).where(and(eq(subscriptions.guestSessionId,sessionId),inArray(subscriptions.status,["active","trialing"]))).limit(1);
  return Response.json({active:rows.length>0,status:rows[0]?.status||"none",currentPeriodEnd:rows[0]?.currentPeriodEnd||null});
}
