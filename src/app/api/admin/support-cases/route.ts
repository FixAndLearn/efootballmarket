import { NextRequest, NextResponse } from "next/server";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { SUPPORT_STATUSES, supportCaseUpdate } from "@/lib/support/cases";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const ADMIN_COLUMNS = "id, case_number, user_id, order_id, topic, reference, description, status, revision, public_response, created_at, updated_at";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminContext({ requireServiceRole: true });
    if ("error" in auth) return auth.error;
    const filter = req.nextUrl.searchParams.get("status") || "active";
    const rawPage = req.nextUrl.searchParams.get("page") || "0";
    if (!["active", "all", ...SUPPORT_STATUSES].includes(filter) || !/^\d{1,4}$/.test(rawPage) || Number(rawPage) > 1000) {
      return respond({ error: "Invalid case queue filter or page." }, 400);
    }
    const page = Number(rawPage);
    const pageSize = 40;
    let query = auth.admin.from("support_cases").select(ADMIN_COLUMNS, { count: "exact" });
    if (filter === "active") query = query.in("status", ["open", "in_progress"]);
    else if (filter !== "all") query = query.eq("status", filter);
    const { data, count, error } = await query.order("created_at", { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) {
      console.error("Could not list support queue:", error.code);
      return respond({ error: "Could not load the support queue." }, 503);
    }
    return respond({ cases: data || [], total: count || 0, page, pageSize });
  } catch {
    return respond({ error: "Support queue is temporarily unavailable." }, 503);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdminContext({ requireServiceRole: true });
    if ("error" in auth) return auth.error;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return respond({ error: "Send JSON case details." }, 415);
    }
    if (Number(req.headers.get("content-length") || 0) > 8000) {
      return respond({ error: "Case response is too long." }, 413);
    }
    const text = await readBoundedRequestText(req, 8000);
    if (text === null) return respond({ error: "Case response is too long." }, 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return respond({ error: "Invalid case details." }, 400); }
    const parsed = supportCaseUpdate.safeParse(body);
    if (!parsed.success) return respond({ error: "Invalid case update. Refresh the case and include a 10–2000 character, secret-free response when resolving." }, 400);
    const { caseId, revision, status, publicResponse } = parsed.data;

    const { data: existing, error: existingError } = await auth.admin.from("support_cases")
      .select("id, user_id, status, revision")
      .eq("id", caseId)
      .maybeSingle();
    if (existingError) return respond({ error: "Could not verify the case." }, 503);
    if (!existing) return respond({ error: "Case not found." }, 404);
    if (existing.revision !== revision) return respond({ error: "This case changed. Refresh it before responding." }, 409);

    const { data: updated, error } = await auth.admin.from("support_cases")
      .update({
        status,
        ...(publicResponse ? { public_response: publicResponse } : {}),
        updated_by: auth.user.id,
        updated_at: new Date().toISOString(),
        revision: revision + 1,
      })
      .eq("id", caseId)
      .eq("revision", revision)
      .select(ADMIN_COLUMNS)
      .maybeSingle();
    if (error) {
      console.error("Could not update support case:", error.code);
      return respond({ error: "Case update failed. Refresh and try again." }, 503);
    }
    if (!updated) return respond({ error: "This case changed. Refresh it before responding." }, 409);

    await writeAdminAuditLog(auth.admin, {
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "SUPPORT_CASE_UPDATED",
      resourceType: "support_cases",
      resourceId: caseId,
      changes: { previousStatus: existing.status, status, hasResponse: Boolean(publicResponse) },
      req,
    });

    // The user gets a private in-app notification. Never put case text, contact
    // details, or a staff response into the notification body.
    try {
      const { error: notificationError } = await auth.admin.from("notifications").insert({
        recipient_id: updated.user_id,
        type: "support_update",
        title: "Support case updated",
        message: `${updated.case_number}: ${status.replaceAll("_", " ")}. Sign in to read the desk response.`,
        action_url: "/contact#my-support-cases",
        is_read: false,
      });
      if (notificationError) console.warn("Support case updated, but the in-app notification failed:", notificationError.code);
    } catch {
      // Never tell staff a saved update failed merely because a best-effort
      // notification service threw. The case record remains the source of truth.
      console.warn("Support case updated, but the in-app notification could not be sent.");
    }

    return respond({ success: true, case: updated });
  } catch {
    return respond({ error: "Support case update is temporarily unavailable." }, 503);
  }
}
