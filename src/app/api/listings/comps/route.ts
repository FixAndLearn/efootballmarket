import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { computeListingFairValue } from "@/lib/marketplace/fairValue";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const ovr = Number(sp.get("ovr")) || 3100;
    const epics = Number(sp.get("epics")) || 0;
    const coins = Number(sp.get("coins")) || 0;
    const price = Number(sp.get("price")) || 0;
    const platform = sp.get("platform") || "android";
    const konamiStatus = sp.get("konami") || "unlinked";
    const previousPrice = Number(sp.get("previousPrice")) || null;

    const supabase = await createServerSupabaseClient();
    const { data: comps } = await supabase
      .from("listings")
      .select(
        "price, overall_team_strength, epic_players_count, big_time_players_count, coin_balance, platform, konami_id_status"
      )
      .in("status", ["published", "sold"])
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);

    const analysis = computeListingFairValue(
      {
        price,
        overall_team_strength: ovr,
        epic_players_count: epics,
        coin_balance: coins,
        platform,
        konami_id_status: konamiStatus,
        previous_price: previousPrice,
      },
      (comps || []) as any[]
    );

    return NextResponse.json(analysis, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Could not calculate market comparables." },
      { status: 500 }
    );
  }
}
