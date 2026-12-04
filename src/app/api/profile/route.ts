import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { isKenyanMobileNumber, normalizePhoneNumber } from "@/lib/utils/phone";
import { isEmailDerivedUsername, isReservedUsername } from "@/lib/profile/username";
import { canProvisionGoogleProfile } from "@/lib/auth/googleConsent";

export const dynamic = "force-dynamic";

const saveProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(""),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{3,24}$/),
  phoneNumber: z.string().trim().max(32).default(""),
});

export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please sign in again to save your profile." }, { status: 401 });
    }

    const rate = await checkRateLimit(
      `profile_save:${user.id}:${getClientIp(req)}`,
      10,
      60_000
    );
    if (!rate.success) {
      return NextResponse.json({ error: "Too many save attempts. Please wait a minute and try again." }, { status: 429 });
    }

    const parsed = saveProfileSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Check your name and username, then try again." }, { status: 400 });
    }
    const input = parsed.data;
    if (isReservedUsername(input.username)) {
      return NextResponse.json({ error: "That username is reserved. Please choose another." }, { status: 400 });
    }
    if (isEmailDerivedUsername(input.username, user.email)) {
      return NextResponse.json({ error: "Choose a public username other than your email address." }, { status: 400 });
    }

    let phoneNumber = "";
    if (input.phoneNumber) {
      const normalized = normalizePhoneNumber(input.phoneNumber);
      if (!isKenyanMobileNumber(input.phoneNumber)) {
        return NextResponse.json({ error: "Enter a Kenyan mobile number, such as 0712345678 or +254712345678." }, { status: 400 });
      }
      phoneNumber = normalized.international;
    }

    const patch = {
      first_name: input.firstName,
      last_name: input.lastName,
      username: input.username,
      phone_number: phoneNumber,
      country: "KEN",
    };

    // Use the trusted server client so an absent profile can be created as
    // well as an existing one updated. Only user-editable columns are written;
    // role, balances, verification, and suspension fields are never accepted.
    if (hasServiceRoleKey()) {
      const admin = createAdminClient();
      const { data: existing, error: lookupError } = await admin
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!existing && !canProvisionGoogleProfile(user)) {
        return NextResponse.json(
          {
            code: "GOOGLE_REGISTRATION_REQUIRED",
            error: "Complete Google registration from the Sign Up page first.",
          },
          { status: 403 }
        );
      }

      const { data: usernameOwner, error: usernameError } = await admin
        .from("profiles")
        .select("id")
        .eq("username", input.username)
        .maybeSingle();
      if (usernameError) throw usernameError;
      if (usernameOwner && usernameOwner.id !== user.id) {
        return NextResponse.json({ error: "That username is already taken. Choose another one." }, { status: 409 });
      }

      const result = existing
        ? await admin.from("profiles").update(patch).eq("id", user.id)
        : await admin.from("profiles").insert({ id: user.id, email: user.email || null, ...patch });
      if (result.error) {
        if (result.error.code === "23505") {
          return NextResponse.json({ error: "That username is already taken. Choose another one." }, { status: 409 });
        }
        throw result.error;
      }

      if (!existing) {
        await admin
          .from("user_roles")
          .upsert(
            { user_id: user.id, role_id: "buyer" },
            { onConflict: "user_id,role_id", ignoreDuplicates: true }
          );
      }
    } else {
      // Existing accounts can still update only the five granted profile
      // columns through RLS. Creating a missing profile requires the server key.
      const { data: ownProfile, error: ownProfileError } = await supabase.rpc("get_my_profile");
      if (ownProfileError) throw ownProfileError;
      const rows = Array.isArray(ownProfile) ? ownProfile : ownProfile ? [ownProfile] : [];
      if (!rows.length) {
        return NextResponse.json({ error: "Profile setup is temporarily unavailable. Please contact support." }, { status: 503 });
      }

      const { data: usernameOwner, error: usernameError } = await supabase
        .from("profiles")
        .select("id")
        .eq("username", input.username)
        .maybeSingle();
      if (usernameError) throw usernameError;
      if (usernameOwner && usernameOwner.id !== user.id) {
        return NextResponse.json({ error: "That username is already taken. Choose another one." }, { status: 409 });
      }

      const { error: updateError } = await supabase
        .from("profiles")
        .update(patch)
        .eq("id", user.id);
      if (updateError) {
        if (updateError.code === "23505") {
          return NextResponse.json({ error: "That username is already taken. Choose another one." }, { status: 409 });
        }
        throw updateError;
      }
    }

    return NextResponse.json({ success: true, username: input.username });
  } catch (error: any) {
    console.error("Profile save failed:", error?.message || "Unknown error");
    return NextResponse.json({ error: "Could not save your profile right now. Please try again." }, { status: 500 });
  }
}
