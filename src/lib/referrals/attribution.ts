import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";

export const REFERRAL_COOKIE = "efm_referral";
export const REFERRAL_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validReferralCode(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9_-]{3,50}$/i.test(value);
}

type Referral = { inviterId: string; invitationId: string | null; capturedAt: number };

function sign(value: string): Buffer {
  if (!hasServiceRoleKey()) throw new Error("Referral attribution is unavailable.");
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .update(`efm-referral-v1\0${value}`).digest();
}

/** Signed, host-only, HttpOnly referral context. The browser cannot claim a
 * different inviter after an account has been created. Never store PII here.
 */
export function createReferralToken(referral: Referral): string {
  const payload = Buffer.from(JSON.stringify({ v: 1, ...referral })).toString("base64url");
  return `${payload}.${sign(payload).toString("base64url")}`;
}

export function readReferralToken(value: string | undefined, now = Date.now()): Referral | null {
  try {
    if (!value || value.length > 500) return null;
    const [payload, signature, rest] = value.split(".");
    if (!payload || !signature || rest) return null;
    const actual = Buffer.from(signature, "base64url");
    const expected = sign(payload);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data || typeof data !== "object") return null;
    const token = data as Record<string, unknown>;
    if (token.v !== 1 || typeof token.inviterId !== "string" || !UUID.test(token.inviterId) ||
        (token.invitationId !== null && (typeof token.invitationId !== "string" || !UUID.test(token.invitationId))) ||
        !Number.isSafeInteger(token.capturedAt) || (token.capturedAt as number) > now + 5_000 ||
        (token.capturedAt as number) < now - REFERRAL_MAX_AGE_SECONDS * 1_000) return null;
    return { inviterId: token.inviterId, invitationId: token.invitationId as string | null, capturedAt: token.capturedAt as number };
  } catch { return null; }
}

/** Called only after an authenticated profile exists. The service-only DB RPC
 * checks verified identity, signup time, inviter, email-token binding and
 * uniqueness in ONE transaction. Repeated callback/sync attempts are safe.
 */
export async function claimReferralForNewUser(request: NextRequest, userId: string): Promise<"recorded" | "already_recorded" | "ineligible" | "none" | "unavailable"> {
  const rawToken = request.cookies.get(REFERRAL_COOKIE)?.value;
  if (!rawToken) return "none";
  if (!hasServiceRoleKey()) return "unavailable";
  const referral = readReferralToken(rawToken);
  if (!referral) return "ineligible";
  try {
    const { data, error } = await createAdminClient().rpc("record_verified_referral", {
      p_joined_user_id: userId,
      p_inviter_id: referral.inviterId,
      p_captured_at: new Date(referral.capturedAt).toISOString(),
      p_invitation_id: referral.invitationId,
    });
    if (error) {
      console.warn("Referral attribution unavailable:", error.code);
      return "unavailable";
    }
    return data === "recorded" || data === "already_recorded" ? data : "ineligible";
  } catch {
    return "unavailable";
  }
}
