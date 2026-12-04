const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "support", "help", "helpdesk", "escrow",
  "efootballmarket", "efm", "official", "staff", "team", "moderator",
  "mod", "system", "root", "owner", "seller", "buyer", "payments",
  "billing", "security", "verify", "verified", "dispute", "customer",
  "service", "customercare", "marketplace",
]);

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username.trim().toLowerCase());
}

/** The auth trigger once derived public handles from Google email prefixes. */
export function isEmailDerivedUsername(username: string, email?: string | null): boolean {
  const localPart = email?.split("@")[0]?.trim().toLowerCase() || "";
  if (!localPart) return false;
  const normalized = localPart.replace(/[^a-z0-9_-]/g, "").slice(0, 24);
  const candidate = username.trim().toLowerCase();
  return candidate === localPart || (normalized.length >= 3 && candidate === normalized);
}

/** A fallback is preferable to publishing an invalid or staff-impersonating handle. */
export function getSignupUsername(
  candidate: unknown,
  userId: string,
  email?: string | null
): string {
  const cleaned = typeof candidate === "string" ? candidate.trim().toLowerCase() : "";
  return /^[a-z0-9_-]{3,24}$/.test(cleaned) && !isReservedUsername(cleaned) && !isEmailDerivedUsername(cleaned, email)
    ? cleaned
    : `trader_${userId.replace(/-/g, "").slice(0, 12)}`;
}
