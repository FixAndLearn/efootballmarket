import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext } from "@/lib/security/adminApi";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 20;
const HEADERS = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers: HEADERS });
const STATUSES = ["open", "pending", "under_review", "needs_info", "approved", "rejected", "revoked", "all"] as const;

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const params = req.nextUrl.searchParams;
    if ([...params.keys()].some((key) => !["status", "page", "count"].includes(key)) || new Set(params.keys()).size !== params.size) {
      return respond({ error: "Invalid queue filter." }, 400);
    }
    if (params.get("count") === "true" && params.size === 1) {
      const { count, error } = await ctx.admin.from("seller_verification_requests")
        .select("id", { count: "exact", head: true }).in("status", ["pending", "under_review", "needs_info"]);
      if (error || count === null) throw error || new Error("Missing count");
      return respond({ pendingVerifications: count });
    }
    if (params.has("count")) return respond({ error: "Invalid queue filter." }, 400);
    const status = params.get("status") || "open";
    const rawPage = params.get("page") || "0";
    if (!STATUSES.includes(status as typeof STATUSES[number]) || !/^\d{1,5}$/.test(rawPage) || Number(rawPage) > 10_000) {
      return respond({ error: "Invalid queue filter or page." }, 400);
    }
    const page = Number(rawPage);
    let list = ctx.admin.from("seller_verification_requests")
      .select("id, seller_id, game_display_name, game_platform, seller_note, status, admin_note, created_at, reviewed_at, seller:profiles!seller_verification_requests_seller_id_fkey(id, username, phone_number, is_efm_trust_verified)", { count: "exact" })
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (status === "open") list = list.in("status", ["pending", "under_review", "needs_info"]);
    else if (status !== "all") list = list.eq("status", status);
    const [results, openCount] = await Promise.all([
      list,
      ctx.admin.from("seller_verification_requests")
        .select("id", { count: "exact", head: true }).in("status", ["pending", "under_review", "needs_info"]),
    ]);
    if (results.error || results.count === null || !Array.isArray(results.data) || openCount.error || openCount.count === null) {
      throw results.error || openCount.error || new Error("Incomplete queue response");
    }
    return respond({ requests: results.data, total: results.count, openCount: openCount.count, page, pageSize: PAGE_SIZE });
  } catch (error: any) {
    console.warn("Admin verification queue unavailable:", error?.code);
    return respond({ error: "Could not load verification requests. Retry before reviewing." }, 503);
  }
}

const reviewSchema = z.object({
  requestId: z.string().uuid(),
  action: z.enum(["under_review", "needs_info", "approve", "reject", "revoke"]),
  note: z.string().trim().max(600).optional().default(""),
  confirmedContactCheck: z.boolean().optional(),
  confirmedLiveOwnership: z.boolean().optional(),
}).strict().superRefine((input, context) => {
  if (["needs_info", "reject", "revoke"].includes(input.action) && input.note.length < 10) {
    context.addIssue({ code: "custom", path: ["note"], message: "Give the seller a clear note (at least 10 characters)." });
  }
  if (input.action === "approve" && (input.note.length < 20 || !input.confirmedContactCheck || !input.confirmedLiveOwnership)) {
    context.addIssue({ code: "custom", path: ["confirmedLiveOwnership"], message: "Record a 20-character review note and confirm contact and live in-game ownership checks." });
  }
});

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON review details." }, 415);
    const text = await readBoundedRequestText(req, 1_500);
    if (text === null) return respond({ error: "Review is too large." }, 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return respond({ error: "Invalid review request." }, 400); }
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) return respond({ error: parsed.error.issues[0]?.message || "Invalid review request." }, 400);
    const { requestId, action, note } = parsed.data;

    const { data: current, error: lookupError } = await ctx.admin.from("seller_verification_requests")
      .select("id, status").eq("id", requestId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!current) return respond({ error: "Verification request not found." }, 404);
    if (current.status === "approved" ? action !== "revoke" :
        !["pending", "under_review", "needs_info"].includes(current.status) || action === "revoke") {
      return respond({ error: "This review has changed or is already closed. Refresh the queue." }, 409);
    }
    const nextStatus = action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "revoke" ? "revoked" : action;
    if (nextStatus === current.status) return respond({ error: "This review is already at that stage. Choose a new decision." }, 409);
    const { data: updated, error: updateError } = await ctx.admin.from("seller_verification_requests")
      .update({
        status: nextStatus, admin_note: note || null, reviewed_by: ctx.user.id,
        reviewed_at: ["approve", "reject", "revoke"].includes(action) ? new Date().toISOString() : null,
      })
      .eq("id", requestId).eq("status", current.status)
      .select("id, status").maybeSingle();
    // A database trigger validates transitions and atomically updates the
    // badge, inserts the seller's notice and writes a private audit entry.
    // No separate profile update can leave a half-approved trust check.
    if (updateError) {
      console.warn("Trust review transaction failed:", updateError.code);
      return respond({ error: "Could not save the review. Badge and request remain unchanged; refresh before retrying." }, 503);
    }
    if (!updated) return respond({ error: "This review changed in another session. Refresh the queue." }, 409);
    return respond({ success: true, status: updated.status, notificationRecorded: true });
  } catch (error: any) {
    console.warn("Admin trust review unavailable:", error?.code);
    return respond({ error: "Could not update this verification request. Refresh before retrying." }, 503);
  }
}
