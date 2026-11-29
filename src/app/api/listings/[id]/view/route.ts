import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, isValidUuid } from "@/lib/security/guards";

export const dynamic = "force-dynamic";

const BOT_UA_PATTERN =
  /bot|crawler|spider|slurp|bingbot|googlebot|facebookexternalhit|whatsapp|telegrambot|twitterbot|linkedinbot|headlesschrome|lighthouse|curl|wget/i;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid listing ID" }, { status: 400 });
    }

    const ua = req.headers.get("user-agent") || "";
    if (!ua || BOT_UA_PATTERN.test(ua)) {
      return NextResponse.json({ counted: false, reason: "automated" });
    }

    const ip = getClientIp(req);
    const rate = await checkRateLimit(`view:${id}:${ip}`, 3, 60_000 * 10);
    if (!rate.success) {
      return NextResponse.json({ counted: false, reason: "rate_limited" });
    }

    const client = hasServiceRoleKey()
      ? createAdminClient()
      : await createServerSupabaseClient();

    const { data: row } = await client
      .from("listings")
      .select("id, status, deleted_at")
      .eq("id", id)
      .maybeSingle();

    if (!row || row.deleted_at || row.status !== "published") {
      return NextResponse.json({ counted: false, reason: "unavailable" });
    }

    const { error } = await client.rpc("increment_listing_views", {
      listing_id: id,
    });

    if (error) {
      console.warn("increment_listing_views failed:", error.message);
      return NextResponse.json({ counted: false }, { status: 503 });
    }

    return NextResponse.json({ counted: true });
  } catch {
    return NextResponse.json({ counted: false }, { status: 500 });
  }
}
