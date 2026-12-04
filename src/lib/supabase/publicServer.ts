import { createClient, SupabaseClient } from "@supabase/supabase-js";

/**
 * Cookie-free anonymous Supabase client for public, cacheable Server Component
 * reads (`unstable_cache` / ISR) that must never invoke `cookies()` or `headers()`.
 */
export function hasLivePublicSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  return Boolean(
    url &&
      anonKey &&
      !url.includes("placeholder-project") &&
      !anonKey.includes("placeholder")
  );
}

export function createPublicSupabaseClient(): SupabaseClient | null {
  if (!hasLivePublicSupabaseConfig()) {
    return null;
  }

  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}
