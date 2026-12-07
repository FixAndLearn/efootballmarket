import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireAdminContext();
    if ("error" in ctx) return ctx.error;
    const { primaryClient: client } = ctx;

    const { data: disputes, error } = await client
      .from("disputes")
      .select(
        "*, order:orders(id, order_number, total_amount, seller_net_amount, currency, status, order_type, created_at, listing:listings!listing_id(id, title, platform, overall_team_strength), buyer:profiles!buyer_id(id, username, phone_number), seller:profiles!seller_id(id, username, phone_number, available_balance, escrow_balance))"
      )
      .order("created_at", { ascending: false });

    if (error) throw error;

    const orderIds = Array.from(new Set((disputes || []).map((d: any) => d.order_id).filter(Boolean)));
    const disputeIds = Array.from(new Set((disputes || []).map((d: any) => d.id).filter(Boolean)));

    const [escrowRes, tableEvidenceRes] = await Promise.all([
      orderIds.length > 0
        ? client
            .from("escrow_accounts")
            .select("order_id, escrow_state, net_amount, held_amount, initial_release_amount, recall_deadline, released_at, completed_at")
            .in("order_id", orderIds)
        : Promise.resolve({ data: [] as any[] }),
      disputeIds.length > 0
        ? client
            .from("dispute_evidence")
            .select("*")
            .in("dispute_id", disputeIds)
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const escrowByOrder = new Map<string, any>();
    for (const e of escrowRes.data || []) {
      escrowByOrder.set(e.order_id, e);
    }

    const tableEvidenceByDispute = new Map<string, any[]>();
    for (const row of tableEvidenceRes.data || []) {
      const list = tableEvidenceByDispute.get(row.dispute_id) || [];
      list.push({
        url: row.file_url || row.url || "",
        title: row.title || "Uploaded Evidence",
        description: row.description || row.notes || "",
        uploaderId: row.uploaded_by || row.uploader_id || null,
        uploaderRole: row.uploader_role || row.role || "Party",
        uploadedAt: row.created_at || null,
      });
      tableEvidenceByDispute.set(row.dispute_id, list);
    }

    const enrichedDisputes = (disputes || []).map((d: any) => {
      let jsonEvidence: any[] = [];
      try {
        if (d.resolution_notes && d.resolution_notes.trim().startsWith("[")) {
          const parsed = JSON.parse(d.resolution_notes);
          if (Array.isArray(parsed)) {
            jsonEvidence = parsed.map((ev: any) => ({
              url: ev.url || "",
              title: ev.title || "Uploaded Screenshot",
              description: ev.description || ev.note || "",
              uploaderId: ev.uploaderId || ev.uploader_id || null,
              uploaderRole: ev.uploaderRole || ev.role || "Party",
              uploadedAt: ev.uploadedAt || ev.uploaded_at || null,
            }));
          }
        }
      } catch {
        jsonEvidence = [];
      }

      const tableEv = tableEvidenceByDispute.get(d.id) || [];
      const seenUrls = new Set(jsonEvidence.map((e) => e.url).filter(Boolean));
      const mergedEvidence = [...jsonEvidence];
      for (const ev of tableEv) {
        if (!ev.url || !seenUrls.has(ev.url)) {
          mergedEvidence.push(ev);
          if (ev.url) seenUrls.add(ev.url);
        }
      }

      const rawOrder = Array.isArray(d.order) ? d.order[0] : d.order;
      const order = rawOrder
        ? {
            ...rawOrder,
            listing: Array.isArray(rawOrder.listing) ? rawOrder.listing[0] : rawOrder.listing,
            buyer: Array.isArray(rawOrder.buyer) ? rawOrder.buyer[0] : rawOrder.buyer,
            seller: Array.isArray(rawOrder.seller) ? rawOrder.seller[0] : rawOrder.seller,
          }
        : null;

      return {
        ...d,
        order,
        escrow: escrowByOrder.get(d.order_id) || null,
        evidenceList: mergedEvidence,
      };
    });

    return NextResponse.json(
      { disputes: enrichedDisputes },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

const resolveDisputeSchema = z.object({
  disputeId: z.string().uuid(),
  orderId: z.string().uuid(),
  action: z.enum(["release_to_seller", "refund_buyer", "dismiss"]),
  notes: z.string().trim().min(3, "Resolution notes required").max(10000),
});

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { user, admin: adminSupabase } = ctx;

    const json = await req.json();
    const parsed = resolveDisputeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid resolution payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { disputeId, orderId, action, notes } = parsed.data;
    // Reopened 2026-12-07 with a super-admin gate. Before the first release,
    // release_to_seller/dismiss credit the seller 80% of net (20% held for the
    // recall window); after it, no money moves and the order completes. The
    // RPC itself is atomic (row locks on order/dispute/escrow, ledger identity
    // check, escrow balance sufficiency check, atomic audit), so the release
    // paths are exposed to super admins only, behind the same verified-reserve
    // check as the buyer-refund path.
    if (action !== "refund_buyer" && !ctx.isSuperAdmin) {
      return NextResponse.json({
        error: "Only a super admin may rule in the seller's favour (release or dismissal); those move or preserve the seller's funds. Ask a super admin to review the evidence.",
      }, { status: 403 });
    }

    // A completed/post-release order may have no recoverable reserve. The old
    // RPC can still label it refund_pending, although the manual-refund RPC
    // then refuses a zero-held payout. Never promise a payout from absent
    // escrow funds. The DB RPC repeats the equivalent checks transactionally.
    const [orderProof, escrowProof] = await Promise.all([
      adminSupabase.from("orders").select("status, order_type").eq("id", orderId).maybeSingle(),
      adminSupabase.from("escrow_accounts")
        .select("escrow_state, net_amount, initial_release_amount, held_amount, released_at, completed_at")
        .eq("order_id", orderId).maybeSingle(),
    ]);
    if (orderProof.error || escrowProof.error) {
      return NextResponse.json({ error: "Could not verify the disputed order and its held reserve. No ruling was recorded." }, { status: 503 });
    }
    const order = orderProof.data;
    const escrow = escrowProof.data;
    const held = Number(escrow?.held_amount);
    const initial = Number(escrow?.initial_release_amount);
    const net = Number(escrow?.net_amount);
    if (order?.order_type !== "purchase" || order.status !== "disputed" ||
        escrow?.escrow_state !== "disputed" || escrow.completed_at ||
        !Number.isFinite(net) || net <= 0 ||
        !(Number.isFinite(held) && held > 0 && held <= net ||
          Number.isFinite(initial) && initial === 0 && !escrow.released_at)) {
      return NextResponse.json({
        error: "This disputed purchase has no verified held reserve for an automated escrow ruling. Escalate to finance for manual review.",
      }, { status: 409 });
    }

    const { data: resolution, error: resolutionError } = await adminSupabase.rpc(
      "resolve_escrow_dispute",
      {
        p_dispute_id: disputeId,
        p_order_id: orderId,
        p_action: action,
        p_reviewed_by: user.id,
        p_notes: notes,
      }
    );

    if (resolutionError) {
      if (resolutionError.code === "P0001") {
        return NextResponse.json(
          { error: "Dispute state changed or is no longer eligible for this action. Refresh and review it before retrying." },
          { status: 409 }
        );
      }
      console.error("Atomic escrow dispute resolution RPC failed; no direct balance fallback was attempted.");
      return NextResponse.json(
        { error: "Dispute resolution is temporarily unavailable. No partial status or balance update was attempted." },
        { status: 503 }
      );
    }

    const result = resolution as {
      dispute_id?: string;
      order_id?: string;
      action?: string;
      status?: string;
      post_release?: boolean;
      changed?: boolean;
    } | null;

    if (
      !result?.dispute_id ||
      result.dispute_id !== disputeId ||
      result.order_id !== orderId ||
      result.action !== action ||
      typeof result.post_release !== "boolean" ||
      typeof result.changed !== "boolean"
    ) {
      console.error("Atomic escrow dispute resolution RPC returned an invalid result.");
      return NextResponse.json(
        { error: "Dispute resolution could not be verified. Contact support before retrying." },
        { status: 503 }
      );
    }

    if (result.changed) {
      await writeAdminAuditLog(adminSupabase, {
        actorId: user.id,
        actorEmail: user.email,
        action: `DISPUTE_${action.toUpperCase()}`,
        resourceType: "disputes",
        resourceId: disputeId,
        changes: { orderId, action, postRelease: result.post_release, notes },
        req,
      });
    }

    const message =
      action === "refund_buyer"
        ? "Refund decision recorded (escrow set to refund_pending). Arrange the manual M-Pesa refund in Orders & Escrow and mark it completed once sent."
        : result.post_release
        ? "Post-release dispute closed. Seller balances were not automatically changed, and any M-Pesa transfer already sent was not reversed."
        : `Dispute resolved successfully (${action}).`;

    return NextResponse.json({
      success: true,
      message,
      idempotent: !result.changed,
      postRelease: result.post_release,
    });
  } catch (error: any) {
    console.error("Dispute resolution error:", error);
    return NextResponse.json({ error: error.message || "Failed to resolve dispute." }, { status: 500 });
  }
}
