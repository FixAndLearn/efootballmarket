/**
 * Share Supabase auth cookies between the production apex and www hosts.
 * Vercel redirects the apex to www, so a host-only cookie could be stranded
 * if an OAuth or navigation request crosses those hosts. Other hosts (such as
 * Vercel previews and localhost) retain the default host-only behavior.
 */
export function getSupabaseCookieOptions(hostname?: string, rememberDevice = false) {
  const currentHostname = (
    hostname ||
    (typeof window !== "undefined" ? window.location.hostname : "")
  )
    .split(":")[0]
    .toLowerCase();

  const isEfootballMarketHost =
    currentHostname === "efootballmarket.co.ke" ||
    currentHostname.endsWith(".efootballmarket.co.ke");

  return {
    ...(isEfootballMarketHost ? { domain: ".efootballmarket.co.ke" } : {}),
    ...(rememberDevice ? { maxAge: 60 * 60 * 24 * 365 } : {}),
  };
}
