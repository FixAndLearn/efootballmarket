export interface ProfileCompletionFields {
  first_name?: string | null;
  username?: string | null;
  phone_number?: string | null;
}

/** Required before an account gets a personalized storefront/contact setup. */
export function getMissingProfileDetails(profile: ProfileCompletionFields | null | undefined): string[] {
  const missing: string[] = [];
  const firstName = profile?.first_name?.trim() || "";
  const username = profile?.username?.trim().toLowerCase() || "";
  const phoneNumber = profile?.phone_number?.trim() || "";

  if (!firstName || firstName.toLowerCase() === "trader") missing.push("firstName");
  if (!username || username.startsWith("trader_")) missing.push("username");
  if (!phoneNumber || phoneNumber === "+254700000000") missing.push("phoneNumber");

  return missing;
}
