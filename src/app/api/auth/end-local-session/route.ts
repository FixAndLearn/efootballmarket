import { NextRequest, NextResponse } from "next/server";
import { getSupabaseSessionCookieNames, hostOnlyExpiredSessionCookie } from "@/lib/auth/sessionCookies";
import { GOOGLE_SIGNUP_CONSENT_COOKIE } from "@/lib/auth/googleConsent";
import { getSupabaseCookieOptions } from "@/lib/supabase/cookieOptions";

export const dynamic = "force-dynamic";

/** Last-resort device logout after the browser's Supabase sign-out has failed.
 * Do not retry a failing auth-service call here: expire the browser's session
 * immediately. This cannot revoke an access token copied to another device.
 * The API origin firewall in middleware rejects cross-site POSTs.
 */
export async function POST(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    return NextResponse.json({ error: "Sign-out is temporarily unavailable." }, { status: 503 });
  }

  const response = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  const cookieOptions = getSupabaseCookieOptions(request.nextUrl.hostname);
  const secure = request.nextUrl.protocol === "https:";
  const names = getSupabaseSessionCookieNames(supabaseUrl, request.cookies.getAll());

  // Supabase uses chunked cookies for larger sessions. Remove every part from
  // both the parent domain (SSR) and this host (browser-created cookies).
  for (const name of names) {
    response.cookies.set(name, "", {
      ...cookieOptions,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
  response.cookies.set("efm_remember_device", "", {
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(GOOGLE_SIGNUP_CONSENT_COOKIE, "", {
    ...cookieOptions,
    secure,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  if (cookieOptions.domain) {
    // Append AFTER response.cookies.set: NextResponse rewrites that header on
    // each .set, and it otherwise cannot represent both scopes with one name.
    for (const name of names) {
      response.headers.append("Set-Cookie", hostOnlyExpiredSessionCookie(name, secure));
    }
  }
  return response;
}
