/** Expire both browser and SSR session cookies after attempting Supabase logout.
 * Also works when the auth service is unavailable. A full navigation after
 * success ensures stale client memory is not reused.
 */
export async function endLocalSessionFallback(): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/end-local-session", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}
