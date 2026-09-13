import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../db";
import { accessGrants, profiles, subscriptions } from "../db/schema";
import { isFlowHFOwner, verifiedUser, verifiedUserState } from "./supabase-auth-server";

export type FlowAccess = "free" | "paid" | "qa";
type Identity = {
  userId: string;
  profileId: string;
  state: Record<string, unknown> | null;
  access: FlowAccess;
  status: string;
  qaPayment: boolean;
  currentPeriodEnd: string | null;
};
export type EntitlementResult =
  | ({ ok: true } & Identity)
  | { ok: false; response: Response };

const isCurrent = (expiresAt: string | null | undefined) =>
  !expiresAt || new Date(expiresAt).getTime() > Date.now();

export async function resolveFlowAccess(request: Request): Promise<EntitlementResult> {
  const user = await verifiedUser(request);
  if (!user) {
    return { ok: false, response: Response.json(
      { error: "Sign in to use this feature.", code: "AUTH_REQUIRED" },
      { status: 401, headers: { "cache-control": "private, no-store" } },
    ) };
  }
  let state: Record<string, unknown> | null;
  try {
    state = await verifiedUserState(request, user.id);
  } catch {
    return { ok: false, response: Response.json(
      { error: "Account preferences are temporarily unavailable. Please retry." },
      { status: 503 },
    ) };
  }
  const db = getDb();
  const existingProfile = await db.select({ id: profiles.id }).from(profiles)
    .where(eq(profiles.authUserId, user.id)).limit(1);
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
    qaPayment: false, currentPeriodEnd: null,
  };

  const [grants, paidRows] = await Promise.all([
    db.select({ kind: accessGrants.kind, expiresAt: accessGrants.expiresAt })
      .from(accessGrants).where(eq(accessGrants.profileId, profileId)),
    db.select({ status: subscriptions.status, currentPeriodEnd: subscriptions.currentPeriodEnd })
      .from(subscriptions).where(and(
        eq(subscriptions.profileId, profileId),
        inArray(subscriptions.status, ["active", "trialing"]),
      )),
  ]);
  const currentGrants = grants.filter((grant) => isCurrent(grant.expiresAt));
  const qa = currentGrants.some((grant) => grant.kind === "qa");
  const qaPayment = currentGrants.some((grant) => grant.kind === "qa_payment");
  const paid = paidRows.find((row) => !!row.currentPeriodEnd && isCurrent(row.currentPeriodEnd));
  return {
    ok: true, userId: user.id, profileId, state,
    access: qa ? "qa" : paid ? "paid" : "free",
    status: qa ? "qa" : paid?.status || "none",
    qaPayment,
    currentPeriodEnd: paid?.currentPeriodEnd || null,
  };
}

export async function requirePremium(request: Request): Promise<EntitlementResult> {
  const result = await resolveFlowAccess(request);
  if (!result.ok || result.access !== "free") return result;
  return { ok: false, response: Response.json({
    error: "Flow+ is required for this feature.",
    code: "FLOW_PLUS_REQUIRED",
    upgrade: { name: "Flow+", amount: 1111, currency: "USD", interval: "month" },
  }, { status: 403, headers: { "cache-control": "private, no-store" } }) };
}
