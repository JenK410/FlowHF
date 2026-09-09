import { createClient, type User } from "@supabase/supabase-js";
import { env } from "cloudflare:workers";

type SupabaseEnv = {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
};

export async function verifiedUser(request: Request): Promise<User | null> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  const authEnv = env as unknown as SupabaseEnv;
  if (
    !token ||
    !authEnv.NEXT_PUBLIC_SUPABASE_URL ||
    !authEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return null;
  const client = createClient(
    authEnv.NEXT_PUBLIC_SUPABASE_URL,
    authEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
  return data.user;
}

export async function verifiedUserState(
  request: Request,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  const authEnv = env as unknown as SupabaseEnv;
  if (
    !token ||
    !authEnv.NEXT_PUBLIC_SUPABASE_URL ||
    !authEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return null;
  const response = await fetch(
    `${authEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/flowhf_user_state?user_id=eq.${encodeURIComponent(userId)}&select=state`,
    {
      headers: {
        apikey: authEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
      cache: "no-store",
    },
  );
  if (!response.ok) {
    throw new Error(`Unable to load verified user state (${response.status}).`);
  }
  const rows = (await response.json()) as Array<{
    state?: Record<string, unknown>;
  }>;
  return rows[0]?.state || null;
}

export const isFlowHFOwner = (user: User | null) =>
  user?.email?.trim().toLowerCase() === "jenniferkolar410@gmail.com";
