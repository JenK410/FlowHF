import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../db";
import { profiles, subscriptions } from "../db/schema";
import {
  isFlowHFOwner,
  verifiedUser,
  verifiedUserState,
} from "./supabase-auth-server";

export type EntitlementResult =
  | {
      ok: true;
      userId: string;
      profileId: string;
      status: string;
      state: Record<string, unknown> | null;
    }
  | { ok: false; response: Response };

export async function requirePremium(
  request: Request,
): Promise<EntitlementResult> {
  const user = await verifiedUser(request);
  if (!user) {
    return {
      ok: false,
      response: Response.json(
        { error: "Sign in to use this feature." },
        { status: 401 },
      ),
    };
  }
  let state: Record<string, unknown> | null;
  try {
    state = await verifiedUserState(request, user.id);
  } catch {
    return {
      ok: false,
      response: Response.json(
        {
          error:
            "Account preferences are temporarily unavailable. Please retry.",
        },
        { status: 503 },
      ),
    };
  }
  if (isFlowHFOwner(user))
    return {
      ok: true,
      userId: user.id,
      profileId: `profile_${user.id}`,
      status: "owner",
      state,
    };
  const profile = await getDb()
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.authUserId, user.id))
    .limit(1);
  if (!profile[0]) {
    return {
      ok: false,
      response: Response.json(
        { error: "An active FlowHF membership is required." },
        { status: 403 },
      ),
    };
  }
  const rows = await getDb()
    .select({
      status: subscriptions.status,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
    })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.profileId, profile[0].id),
        inArray(subscriptions.status, ["active", "trialing"]),
      ),
    )
    .limit(1);
  const row = rows[0];
  const expired =
    !row?.currentPeriodEnd ||
    new Date(row.currentPeriodEnd).getTime() <= Date.now();
  if (!row || expired) {
    return {
      ok: false,
      response: Response.json(
        { error: "An active FlowHF membership is required." },
        { status: 403 },
      ),
    };
  }
  return {
    ok: true,
    userId: user.id,
    profileId: profile[0].id,
    status: row.status,
    state,
  };
}
