import { createServerClient } from "@supabase/ssr";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const token_hash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type");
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
  const canonicalOrigin = process.env.NEXT_PUBLIC_APP_URL || requestUrl.origin || "https://www.efootballmarket.co.ke";
  const response = NextResponse.redirect(new URL(redirectTarget, canonicalOrigin));

  const cookieStore = cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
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

  try {
    if (code) {
      await supabase.auth.exchangeCodeForSession(code);
    } else if (token_hash && type) {
      await supabase.auth.verifyOtp({
        token_hash,
        type: type as any,
      });
    }

    // Auto-sync user profile for OAuth sign-ins (e.g. Google)
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user && hasServiceRoleKey()) {
      const adminSupabase = createAdminClient();
      const { data: existingProfile } = await adminSupabase
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();

      if (!existingProfile) {
        const metadata = user.user_metadata || {};
        const fullName = metadata.full_name || metadata.name || "";
        const nameParts = fullName.split(" ");
        const firstName = metadata.first_name || nameParts[0] || "Trader";
        const lastName = metadata.last_name || nameParts.slice(1).join(" ") || "";
        // A 1-2 character email local part (e.g. "a@x.com") must not become a
        // handle: profiles_username_charset_check requires 3-24 characters.
        const rawHandle = (
          metadata.user_name ||
          user.email?.split("@")[0] ||
          ""
        )
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "")
          .slice(0, 24);
        const baseUsername =
          rawHandle.length >= 3 ? rawHandle : `trader_${user.id.slice(0, 8)}`;

        await adminSupabase.from("profiles").upsert(
          {
            id: user.id,
            username: baseUsername,
            first_name: firstName,
            last_name: lastName,
            phone_number: metadata.phone_number || "+254700000000",
            country: "KEN",
            email: user.email || null,
          },
          { onConflict: "id", ignoreDuplicates: true }
        );

        await adminSupabase.from("user_roles").upsert(
          {
            user_id: user.id,
            role_id: "buyer",
          },
          { onConflict: "user_id,role_id", ignoreDuplicates: true }
        );
      }
    }
  } catch (err) {
    console.warn("Auth callback session exchange error:", err);
  }

  return response;
}
