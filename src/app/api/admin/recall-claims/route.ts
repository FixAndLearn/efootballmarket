import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";

export const dynamic = "force-dynamic";

/**
 * Admin queue for account-recovery claims.
 *
 * A claim freezes money, so an unresolved claim is a stuck payout. This endpoint
 * is the only way to unfreeze it, which is why it resolves through the RPC
 * rather than updating tables directly: the RPC re-checks admin rights, locks
 * the order and escrow rows, and keeps the balances consistent.
 */
export async function GET() {
  try {
    const auth = await requireAdminContext({ requireServiceRole: true });
    if ("error" in auth) return auth.error;
    const client = auth.admin;

    const { data: claims, error } = await client
      .from("account_recall_claims")
      .select(
        `id, order_id, claimant_id, claimed_amount, status, description,
         evidence_urls, konami_notice_reference, resolution_notes,
         resolved_at, created_at,
         order:orders(id, order_number, buyer_id, seller_id, total_amount, status)`
      )
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ claims: claims ?? [] });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed" }, { status: 500 });
  }
}

const resolveSchema = z.object({
  claimId: z.string().uuid(),
  outcome: z.enum(["upheld", "rejected"]),
  notes: z.string().min(3).max(4000),
});

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdminContext({ requireServiceRole: true });
    if ("error" in auth) return auth.error;
    const { user, admin: client } = auth;

    const parsed = resolveSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid resolution payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { claimId, outcome, notes } = parsed.data;

    const { error } = await client.rpc("resolve_account_recall_claim", {
      p_claim_id: claimId,
      p_admin_id: user.id,
      p_outcome: outcome,
      p_notes: notes,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await writeAdminAuditLog(client, {
      actorId: user.id,
      actorEmail: user.email,
      action: outcome === "upheld" ? "RECALL_CLAIM_UPHELD" : "RECALL_CLAIM_REJECTED",
      resourceType: "account_recall_claims",
      resourceId: claimId,
      changes: { outcome, notes },
      req,
    });

    return NextResponse.json({
      success: true,
      // Never claim a refund was sent: an upheld claim parks funds in
      // refund_pending for a manual transfer, matching how every other refund on
      // this platform works.
      message:
        outcome === "upheld"
          ? "Claim upheld. Held funds are parked in refund_pending and the seller is restricted — any approved refund must be arranged manually and confirmed with the buyer."
          : "Claim rejected. Held funds were released to the seller and the order is complete.",
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed" }, { status: 500 });
  }
}
