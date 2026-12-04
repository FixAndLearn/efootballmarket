import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { getSupabaseCookieOptions } from "@/lib/supabase/cookieOptions";
import { getMissingProfileDetails } from "@/lib/profile/completion";
import { getSafeRedirectPath, getPostAuthPath } from "@/lib/auth/flow";
import { getSupabaseSessionCookieNames, hostOnlyExpiredSessionCookie } from "@/lib/auth/sessionCookies";
import {
  GOOGLE_SIGNUP_CONSENT_COOKIE,
  GOOGLE_SIGNUP_CONSENT_METADATA_KEY,
  isFreshGoogleSignupConsent,
} from "@/lib/auth/googleConsent";
import { isKenyanMobileNumber, normalizePhoneNumber } from "@/lib/utils/phone";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { claimIdempotencyKey, completeIdempotencyKey } from "@/lib/security/rateLimiter";
import { claimReferralForNewUser, REFERRAL_COOKIE } from "@/lib/referrals/attribution";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type");
  const providerError = requestUrl.searchParams.get("error");
  const authIntent = requestUrl.searchParams.get("auth_intent");
  let redirectTarget = getSafeRedirectPath(requestUrl.searchParams.get("redirect"));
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

  let sessionExchanged = false;
  const sessionCookieNamesToClear = new Set<string>();
  const endExchangedSession = async () => {
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) console.warn("Could not revoke the exchanged local session:", error.message);
    } catch (error) {
      console.warn("Could not revoke the exchanged local session:", error);
    }
    // Supabase can return an error *before* it removes its cookies (e.g. an
    // auth-service outage). Never send an unregistered Google session back to
    // the browser, even when local sign-out fails. Expire both the session and
    // PKCE chunks for this project, including cookies set in this response.
    for (const name of getSupabaseSessionCookieNames(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      [...cookieStore.getAll(), ...response.cookies.getAll()]
    )) {
      sessionCookieNamesToClear.add(name);
      response.cookies.set(name, "", {
        ...getSupabaseCookieOptions(requestUrl.hostname),
        secure: requestUrl.protocol === "https:",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }
  };

  const failCallback = () => {
    if (redirectTarget === "/reset-password") {
      response.headers.set("Location", new URL("/forgot-password?message=link-expired", requestUrl.origin).toString());
      return;
    }
    const loginUrl = new URL(authIntent === "signup" ? "/register" : "/login", requestUrl.origin);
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
    sessionExchanged = true;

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
    let googleProfileSetupFailed = false;
    let googleConsentMissing = false;
    let googleProfileMissing = false;
    let profileNeedsCompletion: boolean | null = null;
    const consentValue = cookieStore.get(GOOGLE_SIGNUP_CONSENT_COOKIE)?.value;
    const hasSignupConsent = isFreshGoogleSignupConsent(consentValue);

    // Email/legacy auth may retry profile setup. A new Google identity must
    // instead come from the explicit sign-up flow, even if auth.users already
    // exists: the database trigger no longer provisions Google profiles.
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

      googleProfileMissing = !existingProfile;
      if (!profileLookupError && existingProfile) {
        profileNeedsCompletion = getMissingProfileDetails(existingProfile, user.email).length > 0;
      }

      if (isGoogleUser && authIntent === "signup" && !hasSignupConsent) {
        googleConsentMissing = true;
        throw new Error("Google signup has no recent age and Terms self-attestation");
      }

      if (profileLookupError) {
        console.warn("OAuth profile lookup failed:", profileLookupError.message);
        if (isGoogleUser) {
          const recoveryPath = authIntent === "signup" ? "/register" : "/login";
          const recoveryUrl = new URL(recoveryPath, requestUrl.origin);
          recoveryUrl.searchParams.set("message", "google-profile-check-failed");
          if (redirectTarget !== "/dashboard/buyer") {
            recoveryUrl.searchParams.set("redirect", redirectTarget);
          }
          response.headers.set("Location", recoveryUrl.toString());
          redirectedMissingGoogleAccount = true;
        }
      } else if (!existingProfile && isGoogleUser && (authIntent !== "signup" || !hasSignupConsent)) {
        // The auth identity can exist even if the user clicked Sign In first.
        // Never let a magic link or a changed callback query provision an
        // unconsented Google profile in place of the explicit signup flow.
        googleConsentMissing = authIntent === "signup";
        const registerUrl = new URL("/register", requestUrl.origin);
        registerUrl.searchParams.set("message", "google-account-not-found");
        if (redirectTarget !== "/dashboard/buyer") {
          registerUrl.searchParams.set("redirect", redirectTarget);
        }
        response.headers.set("Location", registerUrl.toString());
        redirectedMissingGoogleAccount = true;
      } else if (!existingProfile) {
        if (isGoogleUser) {
          if (!serviceRoleConfigured) {
            throw new Error("Google profile setup requires the server service role");
          }
          const acceptedAt = new Date(Number(consentValue)).toISOString();
          // Only the server can write app_metadata. Other profile-creation APIs
          // reject Google identities without this marker; user_metadata alone
          // is editable by the user and cannot serve as a consent gate.
          const { error: metadataError } = await createAdminClient().auth.admin.updateUserById(user.id, {
            app_metadata: {
              ...user.app_metadata,
              [GOOGLE_SIGNUP_CONSENT_METADATA_KEY]: acceptedAt,
            },
            user_metadata: {
              ...user.user_metadata,
              terms_accepted_at: acceptedAt,
              age_confirmed_at: acceptedAt,
            },
          });
          if (metadataError) throw metadataError;
        }

        const metadata = user.user_metadata || {};
        const fullName = String(metadata.full_name || metadata.name || "").trim();
        const nameParts = fullName.split(/\s+/);
        const firstName = String(metadata.first_name || nameParts[0] || "Trader").trim().slice(0, 60);
        const lastName = String(metadata.last_name || nameParts.slice(1).join(" ") || "").trim().slice(0, 60);
        const rawPhone = String(metadata.phone_number || "");
        const phoneNumber = isKenyanMobileNumber(rawPhone)
          ? normalizePhoneNumber(rawPhone).international
          : "+254700000000";
        // Never derive a public handle from the provider email. A stable ID
        // suffix is unique enough for bootstrapping and can be changed in Profile.
        const baseUsername = `trader_${user.id.replace(/-/g, "").slice(0, 12)}`;

        const { error: profileUpsertError } = await profileClient.from("profiles").upsert(
          {
            id: user.id,
            username: baseUsername,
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
        if (profileUpsertError) {
          throw new Error(`OAuth profile bootstrap failed: ${profileUpsertError.message}`);
        }
        profileNeedsCompletion = getMissingProfileDetails({
          username: baseUsername,
          first_name: firstName,
          phone_number: phoneNumber,
        }, user.email).length > 0;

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
      }
    } catch (profileError) {
      console.warn("OAuth profile bootstrap failed:", profileError);
      profileNeedsCompletion = null;
      googleProfileSetupFailed = isGoogleUser && (authIntent === "signup" || googleProfileMissing);
    }

    if (googleProfileSetupFailed) {
      const registerUrl = new URL("/register", requestUrl.origin);
      registerUrl.searchParams.set("message", googleConsentMissing ? "google-consent-required" : "google-profile-setup-failed");
      if (redirectTarget !== "/dashboard/buyer") {
        registerUrl.searchParams.set("redirect", redirectTarget);
      }
      response.headers.set("Location", registerUrl.toString());
      redirectedMissingGoogleAccount = true;
    }

    if (redirectedMissingGoogleAccount) {
      await endExchangedSession();
    } else if (profileNeedsCompletion !== null && redirectTarget !== "/reset-password") {
      const attribution = await claimReferralForNewUser(request, user.id);
      if (attribution === "recorded" || attribution === "already_recorded" || attribution === "ineligible") {
        response.cookies.set(REFERRAL_COOKIE, "", { path: "/", maxAge: 0 });
      }
      if (attribution === "unavailable") console.warn("Could not record referral after auth callback; sync-profile can retry.");
    }

    // A password-recovery exchange must reach its reset form first; profile
    // completion can be handled after the password is safely changed. Unknown
    // profile status on other auth links must not silently bypass onboarding.
    if (!redirectedMissingGoogleAccount && redirectTarget !== "/reset-password") {
      const destination = getPostAuthPath(redirectTarget, profileNeedsCompletion);
      response.headers.set("Location", new URL(destination, requestUrl.origin).toString());
    }
  } catch (err) {
    console.warn("Auth callback exchange failed:", err);
    // Do not leave a newly exchanged session behind if the user/profile check
    // itself fails. An upstream OAuth error before exchange leaves any prior
    // legitimate browser session alone.
    if (sessionExchanged) await endExchangedSession();
    failCallback();
  }

  if (cookieStore.get(GOOGLE_SIGNUP_CONSENT_COOKIE)) {
    response.cookies.set(GOOGLE_SIGNUP_CONSENT_COOKIE, "", {
      ...getSupabaseCookieOptions(requestUrl.hostname),
      httpOnly: true,
      secure: requestUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
  // Expire host-only browser cookies as well as the parent-domain cookies
  // written by the server. Append after all response.cookies.set calls so
  // NextResponse does not overwrite the additional Set-Cookie headers.
  if (getSupabaseCookieOptions(requestUrl.hostname).domain) {
    for (const name of sessionCookieNamesToClear) {
      response.headers.append("Set-Cookie", hostOnlyExpiredSessionCookie(name, requestUrl.protocol === "https:"));
    }
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
