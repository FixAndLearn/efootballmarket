import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { isAllowedDisputeEvidenceUrl } from "@/lib/security/evidenceUrl";
import { isValidUuid } from "@/lib/security/guards";
import { EscrowService, SecureEscrowDisputeUnavailableError } from "@/services/escrowService";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const disputeSchema = z.object({
  orderId: z.string().uuid(),
  reason: z.enum([
    "credentials_invalid",
    "wrong_account_details",
    "account_recovered_by_seller",
    "missing_players_or_coins",
    "unauthorized_changes",
    "seller_unresponsive",
    "google_linked_breach",
    "account_banned_or_deducted",
    "other",
  ]),
  description: z.string().trim().min(10, "Please provide a detailed description of the dispute").max(10000),
  evidenceUrls: z.array(z.string().url()).optional().default([]),
});

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const orderId = searchParams.get("orderId");

    if (!orderId || !isValidUuid(orderId)) {
      return NextResponse.json({ error: "Valid orderId is required" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const serviceRoleConfigured = hasServiceRoleKey();
    const client = serviceRoleConfigured ? adminSupabase : supabase;

    // Authorization check: only the order buyer, seller, or platform admin can read dispute evidence
    const { data: order } = await client
      .from("orders")
      .select("id, buyer_id, seller_id")
      .eq("id", orderId)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (order.buyer_id !== user.id && order.seller_id !== user.id) {
      const { data: prof, error: profileError } = await client
        .from("profiles")
        .select("role, is_suspended")
        .eq("id", user.id)
        .maybeSingle();
      const isAdmin = Boolean(
        !profileError &&
          prof &&
          isUserAdmin(user.email, prof.role, prof.is_suspended)
      );
      if (!isAdmin) {
        return NextResponse.json(
          { error: "Forbidden: Only parties to this order can view dispute records." },
          { status: 403 }
        );
      }
    }

    const { data: dispute, error } = await client
      .from("disputes")
      .select("*")
      .eq("order_id", orderId)
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

    if (error || !dispute) {
      return NextResponse.json({ dispute: null, evidenceList: [] });
    }

    let evidenceList: any[] = [];
    try {
      if (dispute.resolution_notes && dispute.resolution_notes.startsWith("[")) {
        evidenceList = JSON.parse(dispute.resolution_notes);
      }
    } catch (e) {
      evidenceList = [];
    }

    return NextResponse.json({ dispute, evidenceList });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const json = await req.json();
    const parsed = disputeSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid dispute submission", details: parsed.error.format() }, { status: 400 });
    }

    if (parsed.data.evidenceUrls.some((url) => !isAllowedDisputeEvidenceUrl(url))) {
      return NextResponse.json(
        { error: "Evidence must be uploaded to the marketplace's approved image storage." },
        { status: 400 }
      );
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json(
        { error: "Secure dispute handling is temporarily unavailable. No balance update was attempted; contact support." },
        { status: 503 }
      );
    }

    const primaryClient = createAdminClient();
    const escrowService = new EscrowService(primaryClient);
    const openedDispute = await escrowService.openDispute(
      parsed.data.orderId,
      user.id,
      parsed.data.reason,
      parsed.data.description
    );

    // If evidence URLs were provided, record them on the exact dispute returned by
    // the atomic opener rather than looking up a possibly competing row by timestamp.
    if (parsed.data.evidenceUrls && parsed.data.evidenceUrls.length > 0) {
      const uploaderRole = user.id === openedDispute.sellerId ? "Seller" : "Buyer";
      const initialEvidence = parsed.data.evidenceUrls.map((url, i) => ({
        url,
        title: `Initial Dispute Proof #${i + 1}`,
        description: "Submitted when dispute was opened",
        uploaderId: user.id,
        uploaderRole,
        uploadedAt: new Date().toISOString(),
      }));

      const { error: evidenceError } = await primaryClient
        .from("disputes")
        .update({ resolution_notes: JSON.stringify(initialEvidence) })
        .eq("id", openedDispute.disputeId);

      if (evidenceError) {
        console.warn("Dispute opened, but initial evidence could not be attached.");
      }
    }

    return NextResponse.json({
      success: true,
      message: openedDispute.wasCompleted
        ? "Post-release dispute opened for review. This does not automatically hold seller funds or reverse an M-Pesa transfer already sent."
        : "Dispute opened. Seller-balance release is paused while a moderator reviews the case.",
      idempotent: openedDispute.idempotent,
    });
  } catch (error: any) {
    if (error instanceof SecureEscrowDisputeUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    const message = String(error?.message || "Failed to open dispute.");
    const normalizedMessage = message.toLowerCase();
    const status = normalizedMessage.includes("unauthorized")
      ? 403
      : normalizedMessage.includes("not found")
      ? 404
      : ["already exists", "not eligible", "state changed", "completion states"].some((term) =>
          normalizedMessage.includes(term)
        )
      ? 409
      : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
