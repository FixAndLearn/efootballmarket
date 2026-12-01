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
  return [...new Set(cookies.map(({ name }) => name).filter((name) =>
    name === sessionKey || name.startsWith(`${sessionKey}.`) ||
    name === verifierKey || name.startsWith(`${verifierKey}.`)
  ))];
}
