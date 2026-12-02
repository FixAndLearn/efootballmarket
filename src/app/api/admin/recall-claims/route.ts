import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext } from "@/lib/security/adminApi";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 20;
const headers = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const filters = ["open", "all", "upheld", "rejected"];

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const params = req.nextUrl.searchParams;
    const status = params.get("status") || "open";
    const rawPage = params.get("page") || "0";
    if ([...params.keys()].some((key) => !["status", "page"].includes(key)) ||
        new Set(params.keys()).size !== params.size || !filters.includes(status) ||
        !/^\d{1,5}$/.test(rawPage) || Number(rawPage) > 10_000) return respond({ error: "Invalid claim queue filter or page." }, 400);
    const page = Number(rawPage);
    let list = ctx.admin.from("account_recall_claims").select(
      `id, order_id, claimant_id, claimed_amount, status, description,
       evidence_urls, konami_notice_reference, resolution_notes, resolved_at, created_at,
       order:orders(id, order_number, buyer_id, seller_id, total_amount, status)`, { count: "exact" }
    ).order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (status === "open") list = list.in("status", ["open", "investigating"]);
    else if (status !== "all") list = list.eq("status", status);
    const [items, open] = await Promise.all([
      list,
      ctx.admin.from("account_recall_claims").select("id", { count: "exact", head: true })
        .in("status", ["open", "investigating"]),
    ]);
    if (items.error || items.count === null || open.error || open.count === null || !Array.isArray(items.data)) {
      throw items.error || open.error || new Error("Incomplete claim queue");
    }
    return respond({ claims: items.data, total: items.count, unresolvedCount: open.count, page, pageSize: PAGE_SIZE });
  } catch (err: any) {
    console.warn("Recall queue unavailable:", err?.code);
    return respond({ error: "Could not load account-recovery claims. Retry before deciding." }, 503);
  }
}

const resolveSchema = z.object({
  claimId: z.string().uuid(),
  outcome: z.enum(["upheld", "rejected"]),
  notes: z.string().trim().min(20).max(4000),
}).strict();

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON resolution details." }, 415);
    const text = await readBoundedRequestText(req, 4_500);
    if (text === null) return respond({ error: "Resolution is too large." }, 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { return respond({ error: "Invalid resolution details." }, 400); }
    const parsed = resolveSchema.safeParse(input);
    if (!parsed.success) return respond({ error: "Record a decision with at least 20 characters explaining the evidence." }, 400);
    const { claimId, outcome, notes } = parsed.data;
    // Rejecting through the legacy resolution RPC immediately credits the
    // seller's held 20% (even before the recall deadline). The proposed DB
    // write guard also refuses that transition; do not expose a button that
    // would fail only after the operator reviewed the evidence.
    if (outcome === "rejected") {
      return respond({
        error: "Claim rejection with a seller payout is paused. Leave the held reserve frozen and contact finance for statement-backed reconciliation.",
      }, 409);
    }
    const { error } = await ctx.admin.rpc("resolve_reserved_account_recall_claim", {
      p_claim_id: claimId, p_admin_id: ctx.user.id, p_outcome: outcome, p_notes: notes,
    });
    // The RPC locks order, escrow and claim, posts notices and writes its own
    // audit log atomically. Never send a second, best-effort audit record.
    if (error) {
      console.warn("Recall resolution failed:", error.code);
      if (/already resolved|claim not found|not in a claim-resolution state/i.test(error.message)) {
        return respond({ error: "This claim or its escrow state changed. Refresh the queue before deciding." }, 409);
      }
      return respond({ error: "Could not resolve this claim. Funds remain unchanged; refresh and check the ledger before retrying." }, 503);
    }
    return respond({ success: true, message: "Claim upheld. Held funds are parked in refund_pending; arrange and verify the manual buyer refund separately." });
  } catch (err: any) {
    console.warn("Recall resolution unavailable:", err?.code);
    return respond({ error: "Could not resolve this claim. Refresh before retrying." }, 503);
  }
}
