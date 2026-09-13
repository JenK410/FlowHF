import { verifiedUser, verifiedUserState } from "./supabase-auth-server";

export type AccountAccessResult =
  | {
      ok: true;
      userId: string;
      profileId: string;
      status: "included";
      state: Record<string, unknown> | null;
    }
  | { ok: false; response: Response };

export async function requireAccountAccess(
  request: Request,
): Promise<AccountAccessResult> {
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

  try {
    return {
      ok: true,
      userId: user.id,
      profileId: `profile_${user.id}`,
      status: "included",
      state: await verifiedUserState(request, user.id),
    };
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
}
