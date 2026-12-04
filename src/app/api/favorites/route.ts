import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { ListingService } from "@/services/listingService";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, isValidUuid } from "@/lib/security/guards";

export const dynamic = "force-dynamic";

const favoriteSchema = z.object({
  listingId: z.string().uuid(),
  isFavorited: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get("listingId");
    const listingIdsParam = searchParams.get("listingIds");

    if (listingId && !isValidUuid(listingId)) {
      return NextResponse.json({ error: "Invalid listing ID." }, { status: 400 });
    }
    const listingIds = listingIdsParam
      ? [...new Set(listingIdsParam.split(",").map((id) => id.trim()).filter(Boolean))]
      : [];
    if (listingIds.length > 100 || listingIds.some((id) => !isValidUuid(id))) {
      return NextResponse.json({ error: "Invalid listing ID list." }, { status: 400 });
    }

    if (!user) {
      if (listingId) return NextResponse.json({ isFavorited: false });
      if (listingIdsParam !== null) {
        return NextResponse.json({
          statuses: Object.fromEntries(listingIds.map((id) => [id, false])),
        });
      }
      return NextResponse.json({ favoritedIds: [] });
    }

    const client = hasServiceRoleKey() ? createAdminClient() : supabase;

    if (listingId) {
      const { data, error } = await client
        .from("favorites")
        .select("id")
        .eq("user_id", user.id)
        .eq("listing_id", listingId)
        .maybeSingle();
      if (error) throw error;
      return NextResponse.json({ isFavorited: Boolean(data) });
    }

    if (listingIdsParam !== null) {
      if (listingIds.length === 0) return NextResponse.json({ statuses: {} });
      const { data, error } = await client
        .from("favorites")
        .select("listing_id")
        .eq("user_id", user.id)
        .in("listing_id", listingIds);
      if (error) throw error;
      const savedIds = new Set((data || []).map((row: { listing_id: string }) => row.listing_id));
      return NextResponse.json({
        statuses: Object.fromEntries(listingIds.map((id) => [id, savedIds.has(id)])),
      });
    }

    const { data: rows, error } = await client
      .from("favorites")
      .select("listing_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;

    return NextResponse.json({
      favoritedIds: (rows || []).map((r: { listing_id: string }) => r.listing_id),
    });
  } catch (error) {
    console.error("[favorites] status lookup failed:", error);
    return NextResponse.json(
      { error: "Could not load watchlist status." },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Sign in to save squads to your watchlist." },
        { status: 401 }
      );
    }

    const rate = await checkRateLimit(`fav_toggle:${user.id}:${ip}`, 30, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many watchlist updates. Please wait a moment." },
        { status: 429 }
      );
    }

    const json = await req.json();
    const parsed = favoriteSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid watchlist request." }, { status: 400 });
    }

    const client = hasServiceRoleKey() ? createAdminClient() : supabase;
    const service = new ListingService(client);
    let desiredState = parsed.data.isFavorited;

    // Keep old clients working, while the current UI sends an explicit target
    // state so retries cannot turn a save into an unintended removal.
    if (desiredState === undefined) {
      const { data: existing, error } = await client
        .from("favorites")
        .select("id")
        .eq("user_id", user.id)
        .eq("listing_id", parsed.data.listingId)
        .maybeSingle();
      if (error) throw error;
      desiredState = !existing;
    }

    const result = await service.setFavorite(
      user.id,
      parsed.data.listingId,
      desiredState
    );

    return NextResponse.json({
      success: true,
      listingId: parsed.data.listingId,
      isFavorited: result.isFavorited,
      changed: result.changed,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update watchlist" },
      { status: 500 }
    );
  }
}
