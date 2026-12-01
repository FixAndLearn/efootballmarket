import { isKenyanMobileNumber } from "@/lib/utils/phone";
import { isEmailDerivedUsername, isReservedUsername } from "@/lib/profile/username";

export interface ProfileCompletionFields {
  first_name?: string | null;
  username?: string | null;
  phone_number?: string | null;
}

/** Required before an account gets a personalized storefront/contact setup. */
export function getMissingProfileDetails(
  profile: ProfileCompletionFields | null | undefined,
  email?: string | null
): string[] {
  const missing: string[] = [];
  const firstName = profile?.first_name?.trim() || "";
  const username = profile?.username?.trim().toLowerCase() || "";
  const phoneNumber = profile?.phone_number?.trim() || "";

  if (!firstName || firstName.toLowerCase() === "trader") missing.push("firstName");
  // The auth trigger previously used an email prefix as a public handle for
  // Google users. Ask them to replace it rather than exposing it in storefront links.
  if (
    !/^[a-z0-9_-]{3,24}$/.test(username) ||
    username.startsWith("trader_") ||
    isReservedUsername(username) ||
    isEmailDerivedUsername(username, email)
  ) missing.push("username");
  if (phoneNumber === "+254700000000" || !isKenyanMobileNumber(phoneNumber)) missing.push("phoneNumber");

  return missing;
}
