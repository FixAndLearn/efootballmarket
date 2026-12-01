import { normalizePhoneNumber } from "@/lib/utils/phone";

/** Public searches are exact: a suffix/substring match can implicate someone else. */
export type FraudLookup = { kind: "phone"; value: string } | { kind: "alias"; value: string };

export function parseFraudLookup(raw: unknown): FraudLookup | null {
  if (typeof raw !== "string") return null;
  const input = raw.trim();
  if (input.length < 3 || input.length > 80) return null;

  if (/^[+\d\s().-]+$/.test(input)) {
    if (!/^(?:\+)?[\d\s().-]+$/.test(input)) return null;
    const digits = input.replace(/\D/g, "");
    if (!input.startsWith("+") && !/^(?:0[17]\d{8}|[17]\d{8}|254[17]\d{8})$/.test(digits)) return null;
    const phone = normalizePhoneNumber(input);
    // Non-Kenyan numbers need an explicit country code; local prefixes only
    // work for Kenyan mobiles. Reject ambiguous 10-digit strings rather than
    // implicating a different phone holder via an invented +country code.
    return phone.isValid && /^\+[1-9]\d{9,14}$/.test(phone.international)
      ? { kind: "phone", value: phone.international }
      : null;
  }

  const alias = input.replace(/^@/, "");
  return /^[a-z0-9][a-z0-9._-]{2,39}$/i.test(alias)
    ? { kind: "alias", value: alias }
    : null;
}

/** A moderator writes this separately from the private incident narrative.
 * Block the most common direct contact details and outbound links before a
 * public summary can be published. Human review remains mandatory.
 */
export function safePublicPlatformLabel(value: unknown): string {
  if (typeof value !== "string") return "Reported platform";
  const source = value.toLowerCase().trim();
  // A reporter may paste contact details into the private platform field.
  // Never echo free-form input into a public incident card.
  if (source.startsWith("whatsapp")) return "WhatsApp";
  if (source.startsWith("telegram")) return "Telegram";
  if (source.startsWith("facebook")) return "Facebook";
  if (source.startsWith("instagram")) return "Instagram";
  if (source.startsWith("tiktok")) return "TikTok";
  if (source.startsWith("discord")) return "Discord";
  return "Reported platform";
}

export function safePublicAlias(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = parseFraudLookup(value);
  return parsed?.kind === "alias" && parsed.value === value ? value : undefined;
}

export function isSafePublicIncidentSummary(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 30 && value.trim().length <= 500 &&
    !/[<>\u0000-\u001f\u007f]/.test(value) &&
    !/(?:https?:\/\/|www\.|wa\.me\/|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i.test(value) &&
    !/(?:\+?\d[\d\s().-]{7,}\d)/.test(value);
}
