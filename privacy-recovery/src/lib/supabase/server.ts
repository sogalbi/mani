import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { supabasePublicConfig } from "@/lib/env";

// Per-request client acting as the signed-in user (publishable key + session
// cookie). Database permissions come from RLS and the user's JWT, never from
// a privileged key.
export async function createServerSupabase() {
  const config = supabasePublicConfig();
  if (!config) return null;
  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session on auth routes instead.
        }
      },
    },
  });
}
