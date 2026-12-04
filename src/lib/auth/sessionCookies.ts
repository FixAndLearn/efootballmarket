/** Names of this project's Supabase session/PKCE cookies, including chunked values.
 * Only expire cookies for the configured project; leave other apps' sessions alone.
 */
export function getSupabaseSessionCookieNames(
  supabaseUrl: string,
  cookies: ReadonlyArray<{ name: string }>
): string[] {
  const project = new URL(supabaseUrl).hostname.split(".")[0];
  const sessionKey = `sb-${project}-auth-token`;
  const verifierKey = `${sessionKey}-code-verifier`;
  const isChunk = (name: string, key: string) =>
    name.startsWith(`${key}.`) && /^\d+$/.test(name.slice(key.length + 1));
  return [...new Set(cookies.map(({ name }) => name).filter((name) =>
    name === sessionKey || isChunk(name, sessionKey) ||
    name === verifierKey || isChunk(name, verifierKey)
  ))];
}

/** Clear host-only cookies as well as the domain-scoped auth cookies used on www.
 * Cookie names are validated because this string goes directly into a header.
 */
export function hostOnlyExpiredSessionCookie(name: string, secure: boolean): string {
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) throw new Error("Invalid session cookie name");
  return `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
}
