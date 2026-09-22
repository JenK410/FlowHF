import { createClient, type User } from "@supabase/supabase-js";
import { env } from "cloudflare:workers";

type SupabaseEnv = {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
};

const authConfig = (): SupabaseEnv => {
  const workerEnv = env as unknown as SupabaseEnv;
  const viteEnv = (import.meta as ImportMeta & { env?: SupabaseEnv }).env;
  return {
    // Cloudflare provides bindings through `env` in production. Vite exposes
    // ignored local `.env` values through `import.meta.env`; accepting both
    // keeps the same verifier working in the local worker preview.
    NEXT_PUBLIC_SUPABASE_URL:
      workerEnv.NEXT_PUBLIC_SUPABASE_URL ||
      viteEnv?.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      workerEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      viteEnv?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
};

export async function verifiedUser(request: Request): Promise<User | null> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  const authEnv = authConfig();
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
  if (error && (!error.status || error.status >= 500)) {
    // Network/provider failures are not evidence of an invalid session.
    // Preserve the browser login and let API handlers return a retryable 503.
    console.warn("Authentication provider connection failed", {
      type: error.name,
    });
    throw new Error(`Authentication service unavailable (${error.name}).`);
  }
  if (error || !data.user?.email || !data.user.email_confirmed_at) {
    console.warn("Supabase user verification failed", {
      reason: error
        ? "auth-provider-rejected-token"
        : !data.user?.email
          ? "missing-email"
          : "email-not-confirmed",
      status: error?.status,
      code: error?.code,
      errorType: error?.name,
    });
    return null;
  }
  return data.user;
}

export async function verifiedUserState(
  request: Request,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  const authEnv = authConfig();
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
