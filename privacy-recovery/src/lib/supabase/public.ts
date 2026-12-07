import "server-only";
import { createClient } from "@supabase/supabase-js";

import { supabasePublicConfig } from "@/lib/env";

// Anonymous client for public pages: no cookies, no session. Everything it can
// read is limited by RLS to approved revisions, so results are safe to cache.
export function createPublicClient() {
  const config = supabasePublicConfig();
  if (!config) return null;
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
