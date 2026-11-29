import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const authClient = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await authClient.auth.getUser();
  if (authError || !user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!hasServiceRoleKey()) return { error: NextResponse.json({ error: "Verification queue is temporarily unavailable." }, { status: 503 }) };

  const admin = createAdminClient();
  const { data: profile, error } = await admin.from("profiles").select("role, is_suspended").eq("id", user.id).maybeSingle();
  if (error || !profile || !isUserAdmin(user.email, profile.role, profile.is_suspended)) {
    return { error: NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 }) };
  }
  return { user, admin };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if ("error" in auth) return auth.error;
    const { admin } = auth;

    if (req.nextUrl.searchParams.get("count") === "true") {
      const { count, error } = await admin.from("seller_verification_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
      if (error) throw error;
      return NextResponse.json({ pendingVerifications: count || 0 });
    }

    const status = req.nextUrl.searchParams.get("status") || "open";
    let query = admin
      .from("seller_verification_requests")
      .select("id, seller_id, game_display_name, game_platform, seller_note, status, admin_note, created_at, reviewed_at, seller:profiles!seller_verification_requests_seller_id_fkey(id, username, phone_number, is_efm_trust_verified)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (status === "open") query = query.in("status", ["pending", "under_review", "needs_info"]);
    else if (status !== "all") query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ requests: data || [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    console.error("Admin verification queue failed:", error?.message);
    return NextResponse.json({ error: "Could not load verification requests." }, { status: 500 });
  }
}

const reviewSchema = z.object({
  requestId: z.string().uuid(),
  action: z.enum(["under_review", "needs_info", "approve", "reject", "revoke"]),
  note: z.string().trim().max(600).optional().default(""),
}).superRefine((input, context) => {
  if (["needs_info", "reject", "revoke"].includes(input.action) && input.note.length < 10) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "Give the seller a clear note (at least 10 characters)." });
  }
});

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if ("error" in auth) return auth.error;
    const { user, admin } = auth;
    const parsed = reviewSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Check the action and review note, then try again." }, { status: 400 });
    const { requestId, action, note } = parsed.data;

    const { data: current, error: lookupError } = await admin
      .from("seller_verification_requests")
      .select("id, seller_id, status")
      .eq("id", requestId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!current) return NextResponse.json({ error: "Verification request not found." }, { status: 404 });
    if (["approved", "rejected", "revoked"].includes(current.status) && action !== "revoke") {
      return NextResponse.json({ error: "This request is already closed." }, { status: 409 });
    }

    const nextStatus = action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "revoke" ? "revoked" : action;
    const reviewedAt = ["approve", "reject", "revoke"].includes(action) ? new Date().toISOString() : null;
    const { error: updateRequestError } = await admin
      .from("seller_verification_requests")
      .update({ status: nextStatus, admin_note: note || null, reviewed_by: user.id, reviewed_at: reviewedAt })
      .eq("id", requestId);
    if (updateRequestError) throw updateRequestError;

    if (action === "approve" || action === "revoke") {
      const { error: profileUpdateError } = await admin
        .from("profiles")
        .update({
          is_efm_trust_verified: action === "approve",
          efm_trust_verified_at: action === "approve" ? reviewedAt : null,
        })
        .eq("id", current.seller_id);
      if (profileUpdateError) throw profileUpdateError;
    }

    const message = action === "approve"
      ? "Your EFM Trust Check passed. The EFM Checked badge is now visible on your listings and storefront."
      : action === "needs_info"
        ? `We need one more detail for your EFM Trust Check: ${note}`
        : action === "reject"
          ? `Your EFM Trust Check request was not approved: ${note}`
          : action === "revoke"
            ? `Your EFM Trust-Checked badge was removed: ${note}`
            : "An admin has started reviewing your EFM Trust Check request.";

    await admin.from("notifications").insert({
      recipient_id: current.seller_id,
      type: "seller_verification",
      title: action === "approve" ? "EFM Trust Check approved" : action === "needs_info" ? "One more detail needed" : action === "reject" ? "EFM Trust Check update" : action === "revoke" ? "EFM Trust Check removed" : "EFM Trust Check in review",
      message,
      action_url: "/seller/verification",
      is_read: false,
    });
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: `EFM_SELLER_TRUST_${action.toUpperCase()}`,
      resource_type: "seller_verification_requests",
      resource_id: requestId,
      changes: { seller_id: current.seller_id, status: nextStatus, note: note || null },
    });

    return NextResponse.json({ success: true, status: nextStatus });
  } catch (error: any) {
    console.error("Admin verification review failed:", error?.message);
    return NextResponse.json({ error: "Could not update this verification request." }, { status: 500 });
  }
}
