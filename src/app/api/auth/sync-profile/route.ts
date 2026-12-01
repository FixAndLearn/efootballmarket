import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { isKenyanMobileNumber, normalizePhoneNumber } from "@/lib/utils/phone";
import { getMissingProfileDetails } from "@/lib/profile/completion";
import { getSignupUsername } from "@/lib/profile/username";
import { canProvisionGoogleProfile } from "@/lib/auth/googleConsent";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { claimIdempotencyKey, completeIdempotencyKey } from "@/lib/security/rateLimiter";
import { claimReferralForNewUser, REFERRAL_COOKIE } from "@/lib/referrals/attribution";

export const dynamic = "force-dynamic";

const syncProfileSchema = z.object({
  username: z.string().trim().min(3).max(32).optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  phoneNumber: z.string().trim().max(24).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = getClientIp(req);
    const rate = await checkRateLimit(`sync_prof:${user.id}:${ip}`, 15, 60000);
    if (!rate.success) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = syncProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: "Invalid profile details." }, { status: 400 });
    }
    const input = parsed.data;
    if (input.phoneNumber && !isKenyanMobileNumber(input.phoneNumber)) {
      return NextResponse.json(
        { success: false, error: "Enter a valid Kenyan mobile number (07... or 01...)." },
        { status: 400 }
      );
    }

    const meta = user.user_metadata || {};
    const baseUsername = getSignupUsername(
      input.username || meta.username || meta.user_name,
      user.id,
      user.email
    );
    const firstName = String(input.firstName || meta.first_name || "Trader").trim().slice(0, 60) || "Trader";
    const lastName = String(input.lastName ?? meta.last_name ?? "").trim().slice(0, 60);
    const rawPhone = String(input.phoneNumber || meta.phone_number || "").trim();
    const phoneNumber = isKenyanMobileNumber(rawPhone)
      ? normalizePhoneNumber(rawPhone).international
      : "+254700000000";

    const serviceRoleConfigured = hasServiceRoleKey();
    const client = serviceRoleConfigured ? createAdminClient() : supabase;

    let existing: any = null;
    let existingError: any = null;
    if (serviceRoleConfigured) {
      const res = await client
        .from("profiles")
        .select("id, username, phone_number, first_name")
        .eq("id", user.id)
        .maybeSingle();
      existing = res.data;
      existingError = res.error;
    } else {
      const res = await supabase.rpc("get_my_profile");
      existing = Array.isArray(res.data) ? res.data[0] || null : res.data || null;
      existingError = res.error;
    }
    if (existingError) throw existingError;

    if (!existing) {
      // A new Google identity is not a registered marketplace profile until
      // the OAuth signup callback records the age/Terms self-attestation.
      if (!canProvisionGoogleProfile(user)) {
        return NextResponse.json(
          {
            success: false,
            code: "GOOGLE_REGISTRATION_REQUIRED",
            error: "Complete Google registration from the Sign Up page first.",
          },
          { status: 403 }
        );
      }
      if (!serviceRoleConfigured) {
        return NextResponse.json(
          { success: false, error: "Profile initialization requires server service role configuration." },
          { status: 503 }
        );
      }

      // Check if baseUsername is already taken by another user
      let finalUsername = baseUsername;
      const { data: taken, error: usernameLookupError } = await client
        .from("profiles")
        .select("id")
        .eq("username", baseUsername)
        .maybeSingle();
      if (usernameLookupError) throw usernameLookupError;

      if (taken && taken.id !== user.id) {
        // Use a longer stable suffix to make concurrent signup collisions unlikely,
        // while staying within the 24-character username limit.
        finalUsername = `${baseUsername.slice(0, 15)}_${user.id.replace(/-/g, "").slice(0, 8)}`;
      }

      const { error: profileUpsertError } = await client.from("profiles").upsert(
        {
          id: user.id,
          username: finalUsername,
          first_name: firstName,
          last_name: lastName,
          phone_number: phoneNumber,
          country: "KEN",
          email: user.email || null,
          is_verified_seller: false,
          available_balance: 0.0,
          escrow_balance: 0.0,
        },
        { onConflict: "id", ignoreDuplicates: true }
      );
      if (profileUpsertError) throw profileUpsertError;

      // Alert admin desk once per newly verified account creation
      try {
        const alertClaim = await claimIdempotencyKey<{ success: boolean }>(
          `reg_alert_sent:${user.id}`,
          60_000,
          86_400_000
        );
        if (alertClaim.status === "acquired") {
          dispatchAdminWhatsAppAlert({
            eventType: "NEW_USER_REGISTERED",
            username: finalUsername,
            userEmail: user.email || undefined,
            buyerPhone: phoneNumber === "+254700000000" ? "" : phoneNumber,
          }).catch(() => {});
          await completeIdempotencyKey(
            `reg_alert_sent:${user.id}`,
            alertClaim.ownerToken,
            { success: true },
            86_400_000
          );
        }
      } catch {
        // Non-blocking alert
      }
    } else {
      // Only enrich placeholder fields — never touch balances, role, or verification status
      const patch: Record<string, any> = {};
      if (
        (!existing.phone_number || existing.phone_number === "+254700000000") &&
        phoneNumber &&
        phoneNumber !== "+254700000000"
      ) {
        patch.phone_number = phoneNumber;
      }
      if ((!existing.first_name || existing.first_name === "Trader") && firstName !== "Trader") {
        patch.first_name = firstName;
        if (lastName) patch.last_name = lastName;
      }
      if (Object.keys(patch).length > 0) {
        const { error: profileUpdateError } = await client
          .from("profiles")
          .update(patch)
          .eq("id", user.id);
        if (profileUpdateError) throw profileUpdateError;
      }
    }

    const { error: roleUpsertError } = await client.from("user_roles").upsert(
      { user_id: user.id, role_id: "buyer" },
      { onConflict: "user_id,role_id", ignoreDuplicates: true }
    );
    if (roleUpsertError) throw roleUpsertError;

    let finalProfile: any = null;
    let finalProfileError: any = null;
    if (serviceRoleConfigured) {
      const res = await client
        .from("profiles")
        .select("first_name, username, phone_number")
        .eq("id", user.id)
        .maybeSingle();
      finalProfile = res.data;
      finalProfileError = res.error;
    } else {
      const res = await supabase.rpc("get_my_profile");
      finalProfile = Array.isArray(res.data) ? res.data[0] || null : res.data || null;
      finalProfileError = res.error;
    }
    if (finalProfileError) throw finalProfileError;

    const referralStatus = await claimReferralForNewUser(req, user.id);
    const response = NextResponse.json({
      success: true,
      needsProfileCompletion: getMissingProfileDetails(finalProfile, user.email).length > 0,
      referralStatus,
    }, { headers: { "Cache-Control": "private, no-store" } });
    if (["recorded", "already_recorded", "ineligible"].includes(referralStatus)) {
      response.cookies.set(REFERRAL_COOKIE, "", { path: "/", maxAge: 0 });
    }
    return response;
  } catch (err: any) {
    console.warn("Profile sync notice:", err?.message);
    return NextResponse.json(
      { success: false, error: "Could not finish setting up your profile. Please try again." },
      { status: 500 }
    );
  }
}
