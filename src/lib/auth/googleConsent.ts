export const GOOGLE_SIGNUP_CONSENT_COOKIE = "efm_google_signup_consent";
export const GOOGLE_SIGNUP_CONSENT_MAX_AGE = 10 * 60;
export const GOOGLE_SIGNUP_CONSENT_METADATA_KEY = "efm_google_signup_consented_at";

/** Recent, same-browser self-attestation before creating a Google app profile. */
export function isFreshGoogleSignupConsent(value: string | null | undefined, now = Date.now()): boolean {
  if (!value || !/^\d{13}$/.test(value)) return false;
  const consentTime = Number(value);
  return consentTime <= now && now - consentTime < GOOGLE_SIGNUP_CONSENT_MAX_AGE * 1000;
}

interface AuthIdentity {
  provider?: string;
}

interface AuthUserForGoogleConsent {
  app_metadata?: Record<string, unknown>;
  identities?: AuthIdentity[] | null;
}

/** This flag is written only by the server service role after explicit signup consent. */
export function canProvisionGoogleProfile(user: AuthUserForGoogleConsent): boolean {
  const metadata = user.app_metadata || {};
  const isGoogleAccount =
    metadata.provider === "google" ||
    (Array.isArray(metadata.providers) && metadata.providers.includes("google")) ||
    user.identities?.some((identity) => identity.provider === "google");
  return !isGoogleAccount || typeof metadata[GOOGLE_SIGNUP_CONSENT_METADATA_KEY] === "string";
}
