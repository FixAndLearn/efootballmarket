import { NextRequest, NextResponse } from "next/server";
import { getSupabaseCookieOptions } from "@/lib/supabase/cookieOptions";
import {
  GOOGLE_SIGNUP_CONSENT_COOKIE,
  GOOGLE_SIGNUP_CONSENT_MAX_AGE,
} from "@/lib/auth/googleConsent";

/** Explicit age/terms self-attestation precedes a new Google OAuth signup. */
export async function POST(request: NextRequest) {
  const input = await request.json().catch(() => null);
  if (input?.termsAccepted !== true || input?.ageConfirmed !== true) {
    return NextResponse.json({ error: "Confirm the Terms and that you are at least 18." }, { status: 400 });
  }

  const response = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(GOOGLE_SIGNUP_CONSENT_COOKIE, String(Date.now()), {
    ...getSupabaseCookieOptions(request.nextUrl.hostname),
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: GOOGLE_SIGNUP_CONSENT_MAX_AGE,
  });
  return response;
}
