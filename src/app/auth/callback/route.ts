import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { getSupabaseCookieOptions } from "@/lib/supabase/cookieOptions";
import { getMissingProfileDetails } from "@/lib/profile/completion";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { claimIdempotencyKey, completeIdempotencyKey } from "@/lib/security/rateLimiter";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type");
  const providerError = requestUrl.searchParams.get("error");
  const authIntent = requestUrl.searchParams.get("auth_intent");
  const next = requestUrl.searchParams.get("redirect") || "/dashboard/buyer";

  const cleanedNext = next.trim();
  let redirectTarget =
    cleanedNext.startsWith("/") &&
    !cleanedNext.startsWith("//") &&
    !cleanedNext.includes("\\")
      ? cleanedNext
      : "/dashboard/buyer";
  if (type === "recovery") {
    redirectTarget = "/reset-password";
  }

  // Keep the callback and final navigation on the same host. The PKCE/session
  // cookies are host-scoped; redirecting from the apex host to www (or vice
  // versa) here can make a successful OAuth exchange look like a logged-out
  // session on the destination host.
  const response = NextResponse.redirect(new URL(redirectTarget, requestUrl.origin));
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: getSupabaseCookieOptions(
        requestUrl.hostname,
        cookieStore.get("efm_remember_device")?.value === "1"
      ),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options: any }>) {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  const failCallback = () => {
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("message", "auth-callback-failed");
    if (redirectTarget !== "/dashboard/buyer") {
      loginUrl.searchParams.set("redirect", redirectTarget);
    }
    response.headers.set("Location", loginUrl.toString());
  };

  try {
    if (providerError) {
      throw new Error("OAuth provider returned an error");
    }

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;
    } else if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: type as any,
      });
      if (error) throw error;
    } else {
      throw new Error("Auth callback did not include an exchange code");
    }

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      throw userError || new Error("No authenticated user after callback exchange");
    }

    const isGoogleUser =
      user.app_metadata?.provider === "google" ||
      (Array.isArray(user.app_metadata?.providers) && user.app_metadata.providers.includes("google")) ||
      (user.identities || []).some((identity) => identity.provider === "google");
    let redirectedMissingGoogleAccount = false;
    let googleSignOutFailed = false;
    let googleProfileSetupFailed = false;
    let profileNeedsCompletion = false;

    // Profile bootstrap is best-effort and must not turn a successful auth
    // exchange into an apparent login failure.
    try {
      const serviceRoleConfigured = hasServiceRoleKey();
      const profileClient = serviceRoleConfigured ? createAdminClient() : supabase;
      let existingProfile: any = null;
      let profileLookupError: any = null;
      if (serviceRoleConfigured) {
        const res = await profileClient
          .from("profiles")
          .select("id, username, first_name, phone_number")
          .eq("id", user.id)
          .maybeSingle();
        existingProfile = res.data;
        profileLookupError = res.error;
      } else {
        const res = await supabase.rpc("get_my_profile");
        existingProfile = Array.isArray(res.data) ? res.data[0] || null : res.data || null;
        profileLookupError = res.error;
      }

      if (!profileLookupError && existingProfile) {
        profileNeedsCompletion = getMissingProfileDetails(existingProfile).length > 0;
      }

      if (profileLookupError) {
        console.warn("OAuth profile lookup failed:", profileLookupError.message);
        if (isGoogleUser && (authIntent === "signin" || authIntent === "signup")) {
          const { error: signOutError } = await supabase.auth.signOut();
          if (signOutError) {
            googleSignOutFailed = true;
            throw signOutError;
          }
          const recoveryPath = authIntent === "signup" ? "/register" : "/login";
          const recoveryUrl = new URL(recoveryPath, requestUrl.origin);
          recoveryUrl.searchParams.set("message", "google-profile-check-failed");
          if (redirectTarget !== "/dashboard/buyer") {
            recoveryUrl.searchParams.set("redirect", redirectTarget);
          }
          response.headers.set("Location", recoveryUrl.toString());
          redirectedMissingGoogleAccount = true;
        }
      } else if (!existingProfile && isGoogleUser && authIntent === "signin") {
        // Supabase OAuth can provision the auth identity before our callback.
        // Do not bootstrap an app profile from the sign-in button: sign the
        // session out and guide the user through the explicit registration flow.
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) {
          googleSignOutFailed = true;
          throw signOutError;
        }

        const registerUrl = new URL("/register", requestUrl.origin);
        registerUrl.searchParams.set("message", "google-account-not-found");
        if (redirectTarget !== "/dashboard/buyer") {
          registerUrl.searchParams.set("redirect", redirectTarget);
        }
        response.headers.set("Location", registerUrl.toString());
        redirectedMissingGoogleAccount = true;
      } else if (!existingProfile) {
        const metadata = user.user_metadata || {};
        const fullName = metadata.full_name || metadata.name || "";
        const nameParts = fullName.split(" ");
        const firstName = metadata.first_name || nameParts[0] || "Trader";
        const lastName = metadata.last_name || nameParts.slice(1).join(" ") || "";
        // Never derive a public handle from the provider email. A stable ID
        // suffix is unique enough for bootstrapping and can be changed in Profile.
        const baseUsername = `trader_${user.id.replace(/-/g, "").slice(0, 12)}`;

        const { error: profileUpsertError } = await profileClient.from("profiles").upsert(
          {
            id: user.id,
            username: baseUsername,
            first_name: firstName,
            last_name: lastName,
            phone_number: metadata.phone_number || "+254700000000",
            country: "KEN",
            email: user.email || null,
            is_verified_seller: false,
            available_balance: 0.0,
            escrow_balance: 0.0,
          },
          { onConflict: "id", ignoreDuplicates: true }
        );
        if (profileUpsertError) {
          throw new Error(`OAuth profile bootstrap failed: ${profileUpsertError.message}`);
        }
        profileNeedsCompletion = getMissingProfileDetails({
          username: baseUsername,
          first_name: firstName,
          phone_number: metadata.phone_number || "+254700000000",
        }).length > 0;

        const { error: roleUpsertError } = await profileClient.from("user_roles").upsert(
          {
            user_id: user.id,
            role_id: "buyer",
          },
          { onConflict: "user_id,role_id", ignoreDuplicates: true }
        );
        if (roleUpsertError) {
          throw new Error(`OAuth role bootstrap failed: ${roleUpsertError.message}`);
        }

        try {
          const alertClaim = await claimIdempotencyKey<{ success: boolean }>(
            `reg_alert_sent:${user.id}`,
            60_000,
            86_400_000
          );
          if (alertClaim.status === "acquired") {
            dispatchAdminWhatsAppAlert({
              eventType: "NEW_USER_REGISTERED",
              username: baseUsername,
              userEmail: user.email || undefined,
              buyerPhone: metadata.phone_number || "",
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
      }
    } catch (profileError) {
      console.warn("OAuth profile bootstrap failed:", profileError);
      googleProfileSetupFailed = isGoogleUser && authIntent === "signup";
    }

    if (googleProfileSetupFailed) {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        googleSignOutFailed = true;
        throw signOutError;
      }
      const registerUrl = new URL("/register", requestUrl.origin);
      registerUrl.searchParams.set("message", "google-profile-setup-failed");
      if (redirectTarget !== "/dashboard/buyer") {
        registerUrl.searchParams.set("redirect", redirectTarget);
      }
      response.headers.set("Location", registerUrl.toString());
      redirectedMissingGoogleAccount = true;
    }

    if (googleSignOutFailed) {
      throw new Error("Could not safely end the unregistered Google session");
    }

    if (profileNeedsCompletion && !redirectedMissingGoogleAccount) {
      const profileUrl = new URL("/profile", requestUrl.origin);
      profileUrl.searchParams.set("profile_setup", "required");
      if (redirectTarget !== "/dashboard/buyer") {
        profileUrl.searchParams.set("continue", redirectTarget);
      }
      response.headers.set("Location", profileUrl.toString());
    }
  } catch (err) {
    console.warn("Auth callback exchange failed:", err);
    failCallback();
  }

  response.headers.set("Cache-Control", "no-store");
  return response;
}
