import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../../../../db";
import { profiles, subscriptions } from "../../../../db/schema";
import {
  isFlowHFOwner,
  verifiedUser,
} from "../../../../lib/supabase-auth-server";

export async function GET(request: Request) {
  const user = await verifiedUser(request);
  if (isFlowHFOwner(user))
    return Response.json({ active: true, status: "owner", tier: "all" });
  if (user) {
    const db = getDb();
    let profile = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.authUserId, user.id))
      .limit(1);
    if (!profile[0]) {
      const id = `profile_${user.id}`;
      await db
        .insert(profiles)
        .values({
          id,
          authUserId: user.id,
          verifiedEmail: user.email?.toLowerCase() || null,
          displayName:
            typeof user.user_metadata?.display_name === "string"
              ? user.user_metadata.display_name
              : null,
        })
        .onConflictDoNothing();
      profile = [{ id }];
    }
    if (profile[0]) {
      const rows = await db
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
      const expired =
        !rows[0]?.currentPeriodEnd ||
        new Date(rows[0].currentPeriodEnd).getTime() <= Date.now();
      return Response.json(
        {
          active: rows.length > 0 && !expired,
          status: expired ? "expired" : rows[0]?.status || "none",
          currentPeriodEnd: rows[0]?.currentPeriodEnd || null,
        },
        { headers: { "cache-control": "private, no-store" } },
      );
    }
  }
  return Response.json(
    { active: false, status: "none" },
    { status: 401, headers: { "cache-control": "private, no-store" } },
  );
}
