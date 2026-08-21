import { createClient } from "@supabase/supabase-js";

// These are Supabase's intentionally public browser credentials. Security is
// enforced by Auth plus the database's row-level policies—not by hiding them.
const url = "https://upbjclrqpcgxfuphbvcq.supabase.co";
const key = "sb_publishable_y1D1Gtyw0IOdkbiH7-3dpQ_0zpA8sMn";

export const supabase = url && key
  ? createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
