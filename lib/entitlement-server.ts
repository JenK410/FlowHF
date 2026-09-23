import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { accessGrants, profiles, subscriptions } from "../db/schema";
import { isFlowHFOwner, verifiedUser } from "./supabase-auth-server";
import {serverAccessFromRecords,premiumAccessDecision} from './billing-lifecycle.mjs';

export type FlowAccess = "free" | "paid" | "qa";
type Identity = {
  userId: string;
  profileId: string;
  state: Record<string, unknown> | null;
  access: FlowAccess;
  status: string;
  qaPayment: boolean;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  cancelAt: string | null;
};
export type EntitlementResult =
  | ({ ok: true } & Identity)
  | { ok: false; response: Response };

export async function resolveFlowAccess(request: Request): Promise<EntitlementResult> {
  try { return await resolveVerifiedAccess(request); }
  catch { return {ok:false,response:Response.json({error:'Account access is temporarily unavailable. Please retry.'},{status:503,headers:{'cache-control':'private, no-store'}})}; }
}

async function resolveVerifiedAccess(request: Request): Promise<EntitlementResult> {
  let user;
  try {
    user = await verifiedUser(request);
  } catch {
    // A provider outage must not become an unhandled route error or be
    // misrepresented as a signed-out/Free account.
    return { ok: false, response: Response.json(
      { error: "Account verification is temporarily unavailable. Please retry." },
      { status: 503, headers: { "cache-control": "private, no-store" } },
    ) };
  }
  if (!user) {
    return { ok: false, response: Response.json(
      { error: "Sign in to use this feature.", code: "AUTH_REQUIRED" },
      { status: 401, headers: { "cache-control": "private, no-store" } },
    ) };
  }
  const db = getDb();
  const expectedUser=request.headers.get('x-flowhf-expected-user');
  if(expectedUser && expectedUser!==user.id) return {ok:false,response:Response.json({error:'The signed-in account changed. Retry from your current account.'},{status:409,headers:{'cache-control':'private, no-store'}})};
  const existingProfile = await db.select({ id: profiles.id, preferencesJson: profiles.preferencesJson }).from(profiles)
    .where(eq(profiles.authUserId, user.id)).limit(1);
  // Entitlement depends on verified identity and D1 grants/subscriptions, not
  // legacy preference-service availability. Account bootstrap owns migration.
  let state: Record<string, unknown> | null = null;
  if (existingProfile[0]?.preferencesJson) {
    try {
      const parsed: unknown = JSON.parse(existingProfile[0].preferencesJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        state = parsed as Record<string, unknown>;
    } catch {
      return { ok: false, response: Response.json(
        { error: "Account preferences could not be read. Please retry." },
        { status: 503, headers: { "cache-control": "private, no-store" } },
      ) };
    }
  }
  const profileId = existingProfile[0]?.id || `profile_${user.id}`;
  if (!existingProfile[0]) await db.insert(profiles).values({
      id: profileId,
      authUserId: user.id,
      verifiedEmail: user.email?.trim().toLowerCase() || null,
      displayName: typeof user.user_metadata?.display_name === "string"
        ? user.user_metadata.display_name : null,
    }).onConflictDoNothing();

  // The owner identity is verified from the server token and acts as the
  // entitlement administrator. It is never accepted from client state.
  if (isFlowHFOwner(user)) return {
    ok: true, userId: user.id, profileId, state, access: "qa", status: "qa",
    qaPayment: false, currentPeriodEnd: null, cancelAtPeriodEnd: false, cancelAt: null,
  };

  const [grants, paidRows] = await Promise.all([
    db.select({ profileId:accessGrants.profileId,kind: accessGrants.kind, expiresAt: accessGrants.expiresAt })
      .from(accessGrants).where(eq(accessGrants.profileId, profileId)),
    db.select({ profileId:subscriptions.profileId,billingMode:subscriptions.billingMode,status: subscriptions.status, currentPeriodEnd: subscriptions.currentPeriodEnd, cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd, cancelAt: subscriptions.cancelAt })
      .from(subscriptions).where(eq(subscriptions.profileId, profileId)),
  ]);
  const authority=serverAccessFromRecords({profileId,grants,subscriptions:paidRows});
  return {
    ok: true, userId: user.id, profileId, state,
    ...authority,
  };
}

export async function requirePremium(request: Request): Promise<EntitlementResult> {
  const result = await resolveFlowAccess(request);
  return premiumAccessDecision(result);
}
