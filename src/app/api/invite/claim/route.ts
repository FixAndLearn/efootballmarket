import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { claimReferralForNewUser, REFERRAL_COOKIE } from "@/lib/referrals/attribution";

export const dynamic = "force-dynamic";

/** Retry an unavailable callback attribution without claiming an existing
 * account. The database function re-checks signup time and email verification.
 */
export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Sign in to check your invitation." }, { status: 401 });
  const status = await claimReferralForNewUser(req, user.id);
  if (status === "unavailable") return NextResponse.json({ error: "Invitation credit is temporarily unavailable. Try again later." }, { status: 503 });
  const response = NextResponse.json({ status }, { headers: { "Cache-Control": "private, no-store" } });
  if (["recorded", "already_recorded", "ineligible"].includes(status)) {
    response.cookies.set(REFERRAL_COOKIE, "", { path: "/", maxAge: 0 });
  }
  return response;
}
