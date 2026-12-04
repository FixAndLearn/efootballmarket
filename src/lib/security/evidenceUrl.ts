const SUPABASE_STORAGE_PATH = /^\/storage\/v1\/object\/(?:public|sign)\/listing-images\/[A-Za-z0-9_./%+-]+$/;

/** Accept only images hosted by this app's configured public evidence bucket. */
export function isAllowedDisputeEvidenceUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;

    const configuredSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (configuredSupabaseUrl) {
      const supabaseHost = new URL(configuredSupabaseUrl).host;
      if (url.host === supabaseHost && SUPABASE_STORAGE_PATH.test(url.pathname)) return true;
    }

    // Local disk uploads are a development-only fallback, never accepted in production.
    return (
      process.env.NODE_ENV !== "production" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      url.pathname.startsWith("/uploads/")
    );
  } catch {
    return false;
  }
}
