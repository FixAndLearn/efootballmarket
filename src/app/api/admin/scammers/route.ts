import { requireAdminContext } from "@/lib/security/adminApi";
import { isSafePublicIncidentSummary } from "@/lib/fraud/lookup";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 20;
const HEADERS = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers: HEADERS });
const STATUSES = ["pending", "verified", "dismissed", "appealed_removed", "all"] as const;

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const params = req.nextUrl.searchParams;
    if ([...params.keys()].some((key) => !["status", "page", "count"].includes(key)) || new Set(params.keys()).size !== params.size) {
      return respond({ error: "Invalid queue filter." }, 400);
    }
    if (params.get("count") === "true" && params.size === 1) {
      const { count, error } = await ctx.admin.from("scammer_reports")
        .select("id", { count: "exact", head: true }).eq("verified_status", "pending");
      if (error || count === null) throw error || new Error("Missing count");
      return respond({ pendingScammerReports: count });
    }
    if (params.has("count")) return respond({ error: "Invalid queue filter." }, 400);
    const rawStatus = params.get("status") || "pending";
    const status = rawStatus === "rejected" ? "dismissed" : rawStatus;
    const rawPage = params.get("page") || "0";
    if (!STATUSES.includes(status as typeof STATUSES[number]) || !/^\d{1,5}$/.test(rawPage) || Number(rawPage) > 10_000) {
      return respond({ error: "Invalid queue filter or page." }, 400);
    }
    const page = Number(rawPage);
    let query = ctx.admin.from("scammer_reports")
      .select("id, phone_number, username_alias, platform_source, incident_summary, public_summary, review_reason, amount_scammed_kes, evidence_notes, reporter_contact, verified_status, reviewed_by, created_at", { count: "exact" })
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (status !== "all") query = query.eq("verified_status", status);
    const { data, count, error } = await query;
    if (error || count === null || !Array.isArray(data)) throw error || new Error("Incomplete queue response");
    return respond({ reports: data, total: count, page, pageSize: PAGE_SIZE });
  } catch (err: any) {
    console.warn("[admin/scammers] Queue unavailable:", err?.code);
    return respond({ error: "Could not load scammer reports. Retry before moderating." }, 503);
  }
}

const reviewSchema = z.object({
  reportId: z.string().uuid(),
  action: z.enum(["verify", "dismiss", "remove"]),
  evidenceNotes: z.string().trim().max(1200).optional(),
  publicSummary: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(600).optional(),
}).strict().superRefine((value, context) => {
  if (value.action === "verify") {
    if (!value.evidenceNotes || value.evidenceNotes.length < 20) {
      context.addIssue({ code: "custom", path: ["evidenceNotes"], message: "Record what evidence was independently checked (20+ characters)." });
    }
    if (!isSafePublicIncidentSummary(value.publicSummary)) {
      context.addIssue({ code: "custom", path: ["publicSummary"], message: "Write a public summary (30–500 characters) without links, emails or phone numbers." });
    }
  } else if (!value.reason || value.reason.length < 10) {
    context.addIssue({ code: "custom", path: ["reason"], message: "Record a reason of at least 10 characters." });
  }
});

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON review details." }, 415);
    const text = await readBoundedRequestText(req, 2_500);
    if (text === null) return respond({ error: "Review is too large." }, 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { return respond({ error: "Invalid review request." }, 400); }
    const parsed = reviewSchema.safeParse(input);
    if (!parsed.success) return respond({ error: parsed.error.issues[0]?.message || "Invalid review request." }, 400);

    const { reportId, action, evidenceNotes, publicSummary, reason } = parsed.data;
    const fromStatus = action === "remove" ? "verified" : "pending";
    const nextStatus = action === "verify" ? "verified" : action === "remove" ? "appealed_removed" : "dismissed";
    const update = action === "verify"
      ? { verified_status: nextStatus, evidence_notes: evidenceNotes, public_summary: publicSummary, review_reason: null, reviewed_by: ctx.user.id, updated_at: new Date().toISOString() }
      : { verified_status: nextStatus, review_reason: reason, reviewed_by: ctx.user.id, updated_at: new Date().toISOString() };
    const { data: updated, error } = await ctx.admin.from("scammer_reports")
      .update(update).eq("id", reportId).eq("verified_status", fromStatus)
      .select("id, verified_status").maybeSingle();
    if (error) throw error;
    if (!updated) return respond({ error: "Report is missing or its review status has changed. Refresh the queue." }, 409);

    // Database trigger writes the private audit entry in the same transaction.
    return respond({
      success: true, reportId: updated.id, verifiedStatus: updated.verified_status,
      note: action === "verify" ? "Published after evidence review; the public lookup now uses only your contact-free summary."
        : action === "remove" ? "Report removed from public lookups." : "Report dismissed and hidden from public lookups.",
    });
  } catch (err: any) {
    console.warn("[admin/scammers] Review unavailable:", err?.code);
    return respond({ error: "Could not update the report. Check its status before retrying." }, 503);
  }
}
