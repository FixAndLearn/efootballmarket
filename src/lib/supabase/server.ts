import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { getSupabaseCookieOptions } from "@/lib/supabase/cookieOptions";

export async function createServerSupabaseClient() {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const hostname = (headerStore.get("x-forwarded-host") || headerStore.get("host") || "")
    .split(",")[0]
    .trim();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: getSupabaseCookieOptions(
        hostname,
        cookieStore.get("efm_remember_device")?.value === "1"
      ),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options: any }>) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Cookie writes are unavailable in Server Components; middleware
            // refreshes the auth session for those read-only render paths.
          }
        },
      },
    }
  );
}
