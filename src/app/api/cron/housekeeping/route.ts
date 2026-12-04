import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { getPlatformSettings } from "@/lib/settings/platformSettings";

export const dynamic = "force-dynamic";

/** Daily service-only job. All money and listing-ownership decisions are
 * deferred for operator reconciliation until their provider and deadline
 * evidence can be checked atomically at the DB write boundary. An offline
 * Manual Till transfer may exist without any payment row or receipt claim.
 * Exact counts detect PostgREST row caps instead of reporting partial work. */
export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
    }
    if (!hasServiceRoleKey()) {
      return NextResponse.json(
        { error: "Secure housekeeping operations are unavailable without the server-only service role key." },
        { status: 503 }
      );
    }

    const supabase = createAdminClient();
    const platformSettings = await getPlatformSettings(supabase, { fresh: true });
    const now = new Date();
    const nowIso = now.toISOString();
    const results = {
      auto_released_orders: 0,
      inspection_orders_deferred: 0,
      expired_offers: 0,
      stale_orders_cancelled: 0,
      stale_orders_deferred: 0,
      unlocked_listings: 0,
      locked_listings_deferred: 0,
      recall_remainders_released: 0,
      recall_remainders_deferred: 0,
      runtime_state_pruned: 0,
      errors: [] as string[],
    };
    const reportError = (message: string) => {
      results.errors.push(message);
      console.error("[housekeeping]", message);
    };

    // Prune expired rate-limit and idempotency records independently of money actions.
    try {
      const { data, error } = await supabase.rpc("prune_runtime_state");
      if (error) throw error;
      const raw = (data ?? {}) as Record<string, unknown>;
      results.runtime_state_pruned =
        Number(raw.rate_limit_buckets_pruned || 0) + Number(raw.idempotency_records_pruned || 0);
    } catch (error: any) {
      reportError(`Runtime state pruning error: ${error?.message || "unknown"}`);
    }

    // Never use the fallback 24h default to release real money: the configured
    // inspection window can be longer when the system_settings read is down.
    if (platformSettings.source !== "database") {
      reportError("Step 1 skipped: inspection settings could not be read from the database");
    } else {
      try {
        const { data: orders, error: orderError, count: orderCount } = await supabase
          .from("orders")
          .select("id, status, order_type", { count: "exact" })
          .in("status", ["seller_delivered", "buyer_reviewing"]);
        if (orderError || !Array.isArray(orders) || orderCount !== orders.length) {
          throw new Error(`order fetch incomplete: ${orderError?.message || "row count mismatch"}`);
        }

        if (orders.length > 0) {
          const { data: escrows, error: escrowError, count: escrowCount } = await supabase
            .from("escrow_accounts")
            .select("order_id, inspection_deadline, delivered_at, escrow_state", { count: "exact" })
            .in("order_id", orders.map((order) => order.id));
          if (escrowError || !Array.isArray(escrows) || escrowCount !== escrows.length) {
            throw new Error(`escrow fetch incomplete: ${escrowError?.message || "row count mismatch"}`);
          }
          const byOrder = new Map(escrows.map((row) => [row.order_id, row]));
          for (const order of orders) {
            // Swap top-up funds need both sides' explicit confirmations. The
            // inspection timer for the seller's squad cannot replace that.
            if (order.order_type === "swap") continue;
            if (order.order_type !== "purchase") {
              reportError(`Step 1 order ${order.id}: unknown order type; release deferred`);
              continue;
            }
            const escrow = byOrder.get(order.id);
            if (!escrow || escrow.escrow_state !== order.status) {
              reportError(`Step 1 order ${order.id}: escrow is missing or in a different state`);
              continue;
            }

            const deliveredAt = Date.parse(escrow.delivered_at || "");
            const recordedDeadline = Date.parse(escrow.inspection_deadline || "");
            if (!Number.isFinite(deliveredAt) || !Number.isFinite(recordedDeadline) ||
                recordedDeadline < deliveredAt) {
              reportError(`Step 1 order ${order.id}: delivery or inspection deadline is missing or invalid`);
              continue;
            }
            // Do not shorten a deadline when policy is extended after handover;
            // do not shorten a longer original deadline when policy is reduced.
            const earliestRelease = Math.max(recordedDeadline,
              deliveredAt + platformSettings.escrowInspectionHours * 60 * 60 * 1000);
            if (earliestRelease > now.getTime()) continue;

            const { data: dispute, error: disputeError } = await supabase
              .from("disputes")
              .select("id")
              .eq("order_id", order.id)
              .in("status", ["open", "under_review"])
              .maybeSingle();
            if (disputeError) {
              reportError(`Step 1 order ${order.id}: dispute lookup failed: ${disputeError.message}`);
              continue;
            }
            if (dispute) continue;

            // Re-delivery may replace the vault between this read and the
            // legacy release RPC. That RPC does not recheck the inspection
            // deadline under its own lock. Queue for a statement-backed
            // decision until the current vault/deadline/dispute proof can be
            // made atomic in a separately rehearsed migration.
            results.inspection_orders_deferred += 1;
            reportError(`Step 1 order ${order.id}: inspection elapsed; release deferred for operator reconciliation`);
          }
        }
      } catch (error: any) {
        reportError(`Step 1 failed: ${error?.message || "unknown"}`);
      }
    }

    // Pending offers expire by age OR their explicit expiry, whichever is first.
    try {
      const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();
      const { data, error, count } = await supabase
        .from("listing_offers")
        .update({ status: "expired", updated_at: nowIso }, { count: "exact" })
        .eq("status", "pending")
        .or(`created_at.lt.${fortyEightHoursAgo},expires_at.lt.${nowIso}`)
        .select("id");
      if (error || !Array.isArray(data) || count !== data.length) {
        throw new Error(error?.message || "offer expiry result may be truncated; reconcile changed rows");
      }
      results.expired_offers = data.length;
    } catch (error: any) {
      reportError(`Step 2 offer expiry failed: ${error?.message || "unknown"}`);
    }

    // An offline Manual Till payment can happen without an STK attempt or a
    // submitted receipt. Age and an empty payments table cannot prove that
    // cancelling an order (or freeing its listing) is safe. Queue all stale
    // checkouts for a statement-backed operator decision instead.
    try {
      const staleBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
      const { data: orders, error, count } = await supabase
        .from("orders")
        .select("id", { count: "exact" })
        .eq("status", "payment_pending")
        .lt("created_at", staleBefore);
      if (error || !Array.isArray(orders) || count !== orders.length) {
        throw new Error(error?.message || "stale checkout queue is incomplete");
      }
      results.stale_orders_deferred = orders.length;
      if (orders.length > 0) {
        reportError(`Step 3: ${orders.length} stale checkout(s) require operator reconciliation; none were cancelled`);
      }
    } catch (error: any) {
      reportError(`Step 3 failed: ${error?.message || "unknown"}`);
    }

    // An in_escrow listing without an obviously funded order could be a
    // partially recorded payment or manual hold. Never republish it on a
    // background timer based only on missing database rows.
    try {
      const { count, error } = await supabase
        .from("listings")
        .select("id", { count: "exact", head: true })
        .eq("status", "in_escrow")
        .is("deleted_at", null);
      if (error || typeof count !== "number") {
        throw new Error(error?.message || "locked listing queue count is unavailable");
      }
      // Most in-escrow listings are correctly held for funded orders. Count
      // them for visibility, but do not turn a normal funded sale into a cron
      // failure or imply that every locked listing is orphaned.
      results.locked_listings_deferred = count;
    } catch (error: any) {
      reportError(`Step 4 failed: ${error?.message || "unknown"}`);
    }

    // The legacy remainder RPC permits scheduled callers to release before
    // its deadline and cannot atomically prove the current inspection/claim
    // history from this separate HTTP read. Report due rows for review; never
    // call it automatically until the deadline proof is enforced in the RPC.
    try {
      const { data: escrows, error, count } = await supabase
        .from("escrow_accounts")
        .select("order_id, recall_deadline, held_amount", { count: "exact" })
        .eq("escrow_state", "recall_window")
        .not("recall_deadline", "is", null)
        .lte("recall_deadline", nowIso);
      if (error || !Array.isArray(escrows) || count !== escrows.length) {
        throw new Error(error?.message || "recall queue is incomplete");
      }
      results.recall_remainders_deferred = escrows.length;
      if (escrows.length > 0) {
        reportError(`Step 5: ${escrows.length} recall remainder(s) due for operator reconciliation; none were released`);
      }
    } catch (error: any) {
      reportError(`Step 5 failed: ${error?.message || "unknown"}`);
    }

    // Non-200 status makes partial failures visible to Vercel rather than
    // implying that unverified cancellations/releases succeeded.
    return NextResponse.json(
      { success: results.errors.length === 0, ran_at: nowIso, ...results },
      { status: results.errors.length === 0 ? 200 : 500 }
    );
  } catch (error: any) {
    console.error("Housekeeping cron error:", error);
    return NextResponse.json({ error: "Housekeeping job failed" }, { status: 500 });
  }
}
