import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) {
      return NextResponse.json({ error: "Unauthorized. Please log in to view withdrawals." }, { status: 401 });
    }

    // Releasing a payout or returning its reserve after an uncertain B2C
    // initiation requires a statement-backed protocol we cannot yet prove.
    // Do not newly reserve seller balances for a request the site cannot
    // safely process. The unapplied DB guard blocks older app instances too.
    return NextResponse.json({
      error: "New withdrawal requests are paused while M-Pesa payout reconciliation is reviewed. Your available balance was not reserved or transferred. Existing requests remain visible; contact the Escrow Desk for help.",
    }, { status: 409, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({
      error: "Withdrawal requests are unavailable. No new payout was requested by this action; check existing requests with the Escrow Desk.",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const serviceRoleConfigured = hasServiceRoleKey();
    const primaryClient = serviceRoleConfigured ? adminSupabase : supabase;

    let withdrawals: any[] = [];
    const { data: wData1, error: wErr1 } = await primaryClient
      .from("seller_withdrawals")
      .select("*")
      .eq("seller_id", user.id)
      .order("created_at", { ascending: false });

    if (!wErr1 && wData1) {
      withdrawals = wData1;
    } else {
      const { data: wData2 } = await adminSupabase
        .from("seller_withdrawals")
        .select("*")
        .eq("seller_id", user.id)
        .order("created_at", { ascending: false });

      withdrawals = wData2 || [];
    }

    return NextResponse.json({ withdrawals });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
