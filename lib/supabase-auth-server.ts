import { createClient, type User } from "@supabase/supabase-js";
import { env } from "cloudflare:workers";

type SupabaseEnv = {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
};

export async function verifiedUser(request: Request): Promise<User | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const authEnv = env as unknown as SupabaseEnv;
  if (!token || !authEnv.NEXT_PUBLIC_SUPABASE_URL || !authEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return null;
  const client = createClient(authEnv.NEXT_PUBLIC_SUPABASE_URL, authEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
  return data.user;
}

export const isFlowHFOwner = (user: User | null) =>
  user?.email?.trim().toLowerCase() === "jenniferkolar410@gmail.com";
