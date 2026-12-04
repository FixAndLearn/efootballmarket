import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext } from "@/lib/security/adminApi";

export const dynamic = "force-dynamic";
const listingIdSchema = z.string().uuid();
const LIMIT = 200;

/**
 * Read-only evidence for a human review. This is not an authorization to
 * reopen: the separate REST reads are not a transaction, provider and Till
 * evidence are external, and records may change immediately after this read.
 * Never silently truncate an individual listing's history.
 */
export async function GET(req: NextRequest) {
  const ctx = await requireAdminContext({ requireServiceRole: true });
  if ("error" in ctx) return ctx.error;
  const parsed = listingIdSchema.safeParse(req.nextUrl.searchParams.get("listingId"));
  if (!parsed.success) {
    return NextResponse.json({ error: "A valid listing ID is required." }, { status: 400 });
  }
  const { admin } = ctx;
  try {
    const listing = await admin.from("listings")
      .select("id, title, status, deleted_at, seller_id, reserved_order_id, reserved_until")
      .eq("id", parsed.data).maybeSingle();
    if (listing.error) throw new Error("Listing unavailable");
    if (!listing.data) return NextResponse.json({ error: "Listing not found." }, { status: 404 });

    const orders = await admin.from("orders")
      .select("id, order_number, listing_id, swap_buyer_listing_id, buyer_id, seller_id, status, total_amount, currency, order_type, checkout_protocol_version, created_at, updated_at", { count: "exact" })
      .or(`listing_id.eq.${parsed.data},swap_buyer_listing_id.eq.${parsed.data}`)
      .order("created_at", { ascending: false }).limit(LIMIT);
    if (orders.error || !Array.isArray(orders.data) || orders.count !== orders.data.length) {
      throw new Error("Order history is unavailable or exceeds the review limit");
    }

    const observations = await admin.from("listing_payment_review_observations")
      .select("id, sequence_id, order_id, payment_id, actor_id, evidence_source, reported_outcome, evidence_reference, coverage_start, coverage_end, order_state, payment_state, created_at", { count: "exact" })
      .eq("listing_id", parsed.data).order("sequence_id", { ascending: false }).limit(LIMIT);
    if (observations.error || !Array.isArray(observations.data) || observations.count !== observations.data.length) {
      throw new Error("Recorded observations are unavailable or exceed the review limit");
    }
    const orderIds = orders.data.map((order: any) => order.id);
    let attempts: any[] = [];
    let escrows: any[] = [];
    if (orderIds.length) {
      const [paymentsResult, escrowResult] = await Promise.all([
        admin.from("payments")
          .select("id, order_id, status, payment_method, amount, currency, phone_number, checkout_request_id, merchant_request_id, mpesa_receipt_number, result_code, result_desc, raw_callback, created_at, completed_at", { count: "exact" })
          .in("order_id", orderIds).order("created_at", { ascending: false }).limit(LIMIT),
        admin.from("escrow_accounts")
          .select("id, order_id, escrow_state, gross_amount, net_amount, held_amount, initial_release_amount, released_at, completed_at, updated_at", { count: "exact" })
          .in("order_id", orderIds).limit(LIMIT),
      ]);
      for (const result of [paymentsResult, escrowResult]) {
        if (result.error || !Array.isArray(result.data) || result.count !== result.data.length) {
          throw new Error("Payment or escrow history is unavailable or exceeds the review limit");
        }
      }
      attempts = paymentsResult.data || [];
      escrows = escrowResult.data || [];
    }

    let receipts: any[] = [];
    if (attempts.length) {
      const result = await admin.from("mpesa_settlement_receipts")
        .select("receipt_number, source, entity_id, provider, verification_method, transaction_id, amount, verified_at", { count: "exact" })
        .eq("source", "marketplace").in("entity_id", attempts.map((attempt: any) => String(attempt.id))).limit(LIMIT);
      if (result.error || !Array.isArray(result.data) || result.count !== result.data.length) {
        throw new Error("Settlement history is unavailable or exceeds the review limit");
      }
      receipts = result.data;
    }

    return NextResponse.json({
      listing: listing.data,
      canApproveClearance: process.env.LISTING_CLEARANCE_V3_ENABLED === "true" && ctx.isSuperAdmin,
      orders: orders.data.map((order: any) => ({
        ...order,
        observations: observations.data!.filter((observation: any) => observation.order_id === order.id),
        escrow: escrows.filter((escrow) => escrow.order_id === order.id),
        attempts: attempts.filter((attempt) => attempt.order_id === order.id).map((attempt) => {
          const { raw_callback, ...fields } = attempt;
          return {
            ...fields,
            submittedReceipt: raw_callback?.buyer_submitted_receipt || raw_callback?.receipt_code || null,
            settlementReceipts: receipts.filter((receipt) => receipt.entity_id === String(attempt.id)),
          };
        }),
      })),
      warning: `Read-only and not an atomic snapshot. No row, local status or timer proves no transfer. Independently reconcile every order, provider request and any Manual Till payment before considering clearance. ${process.env.LISTING_CLEARANCE_V3_ENABLED === "true" ? "Clearance requires a separate super-admin decision." : "Reopening is not enabled."}`,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Listing evidence is unavailable or exceeds the review limit. Do not treat this history as clear." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

const observationSchema = z.object({
  listingId: z.string().uuid(), orderId: z.string().uuid(), paymentId: z.string().uuid().nullable(),
  source: z.enum(["customer_report", "provider_record", "merchant_statement"]),
  outcome: z.enum(["cancelled", "failed", "settled", "no_matching_credit", "no_future_payment", "final_cancellation_no_charge", "final_failure_no_charge", "unknown"]),
  reference: z.string().regex(/^[A-Za-z0-9._:-]{5,100}$/),
  coverageStart: z.string().date().nullable(), coverageEnd: z.string().date().nullable(),
}).strict();

/** Records an attributed assertion only; it never settles, cancels or reopens. */
export async function POST(req: NextRequest) {
  const ctx = await requireAdminContext({ requireServiceRole: true });
  if ("error" in ctx) return ctx.error;
  try {
    const body = await req.json();
    if (body?.action === "approve_clearance") {
      if (process.env.LISTING_CLEARANCE_V3_ENABLED !== "true" || !ctx.isSuperAdmin) {
        return NextResponse.json({ error: "Listing clearance is unavailable." }, { status: 403, headers: { "Cache-Control": "no-store" } });
      }
      const clearance = z.object({ action: z.literal("approve_clearance"), listingId: z.string().uuid(),
        confirmation: z.literal("I verified every buyer, provider attempt, and current merchant statement") }).strict().safeParse(body);
      if (!clearance.success) return NextResponse.json({ error: "Explicit review confirmation is required." }, { status: 400, headers: { "Cache-Control": "no-store" } });
      const { data, error } = await ctx.admin.rpc("review_listing_checkout_clearance_v3", { p_listing_id: clearance.data.listingId, p_actor_id: ctx.user.id });
      if (error || !z.string().uuid().safeParse(data).success) {
        return NextResponse.json({ error: "Clearance was not granted. Evidence may be incomplete, stale, contradictory, or a prior order may require separate resolution." }, { status: 409, headers: { "Cache-Control": "no-store" } });
      }
      return NextResponse.json({ id: data, message: "Review recorded. Clearance lasts at most 15 minutes and is invalidated by any change to prior history." }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    const parsed = observationSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid evidence observation." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    const input = parsed.data;
    if ((input.source === "provider_record" && !input.paymentId) ||
        (input.source === "merchant_statement" && (!input.coverageStart || !input.coverageEnd || input.coverageStart > input.coverageEnd)) ||
        (input.source !== "merchant_statement" && (input.coverageStart || input.coverageEnd)) ||
        (input.outcome === "no_future_payment" && (input.source !== "customer_report" || Boolean(input.paymentId))) ||
        (["final_cancellation_no_charge", "final_failure_no_charge"].includes(input.outcome) && input.source !== "provider_record") ||
        (input.source === "merchant_statement" && !["settled", "no_matching_credit", "unknown"].includes(input.outcome))) {
      return NextResponse.json({ error: "The evidence source does not establish that outcome." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const { data, error } = await ctx.admin.rpc("record_listing_payment_observation", {
      p_listing_id: input.listingId, p_order_id: input.orderId, p_payment_id: input.paymentId,
      p_actor_id: ctx.user.id, p_evidence_source: input.source,
      p_reported_outcome: input.outcome, p_evidence_reference: input.reference,
      p_coverage_start: input.coverageStart, p_coverage_end: input.coverageEnd,
    });
    if (error || !z.string().uuid().safeParse(data).success) throw new Error("Observation was not confirmed");
    return NextResponse.json({ id: data, message: "Observation recorded; listing remains blocked." }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not confirm the observation. Check the review history before retrying." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
