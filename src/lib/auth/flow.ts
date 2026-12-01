const DEFAULT_DESTINATION = "/dashboard/buyer";

/** Only same-origin path redirects are allowed after an auth exchange. */
export function getSafeRedirectPath(raw: string | null | undefined): string {
  const path = raw?.trim() || "";
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.length > 2048 ||
    /[\\\u0000-\u001f\u007f]/.test(path)
  ) {
    return DEFAULT_DESTINATION;
  }
  // Callback/API URLs are not landing pages. Reject them to avoid auth-code
  // loops or redirecting a user into a mutating endpoint after sign-in.
  const pathname = path.split(/[?#]/, 1)[0].toLowerCase();
  if (pathname === "/api" || pathname.startsWith("/api/") ||
      pathname === "/auth/callback" || pathname.startsWith("/auth/callback/")) {
    return DEFAULT_DESTINATION;
  }
  return path;
}

/** Never send a new account into checkout before its profile can be checked. */
export function getPostAuthPath(
  redirect: string,
  needsProfileCompletion: boolean | null
): string {
  const safeRedirect = getSafeRedirectPath(redirect);
  if (needsProfileCompletion === false) return safeRedirect;
  const state = needsProfileCompletion === null ? "retry" : "required";
  return `/profile?profile_setup=${state}&continue=${encodeURIComponent(safeRedirect)}`;
}

/** Codes in the configured email templates are exactly eight numeric digits. */
export function isCompleteEmailCode(token: string): boolean {
  return /^\d{8}$/.test(token.trim());
}

/** An OTP response without a session must never be treated as a sign-in. */
export function isSessionForEmail(
  session: { user?: { email?: string | null } | null } | null | undefined,
  email: string
): boolean {
  return Boolean(
    session?.user?.email &&
    session.user.email.trim().toLowerCase() === email.trim().toLowerCase()
  );
}
