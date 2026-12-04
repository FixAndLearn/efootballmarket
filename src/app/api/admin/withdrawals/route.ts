import {
  isMpesaB2CConfigured,
  listAllAuthEmails,
  requireAdminContext,
} from "@/lib/security/adminApi";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireAdminContext();
    if ("error" in ctx) return ctx.error;
    const { admin: adminSupabase, primaryClient } = ctx;

    let fetchedWithdrawals: any[] = [];

    const { data: joinedData, error: joinError } = await primaryClient
      .from("seller_withdrawals")
      .select("*, seller:profiles!seller_withdrawals_seller_id_fkey(id, username, first_name, last_name, phone_number, available_balance)")
      .order("created_at", { ascending: false });

    if (!joinError && joinedData) {
      fetchedWithdrawals = joinedData;
    } else {
      console.warn("Joined withdrawals query warning:", joinError?.message);
      const { data: directData, error: directError } = await primaryClient
        .from("seller_withdrawals")
        .select("*")
        .order("created_at", { ascending: false });

      if (directError) {
        const { data: adminData, error: adminErr } = await adminSupabase
          .from("seller_withdrawals")
          .select("*")
          .order("created_at", { ascending: false });

        if (adminErr) throw adminErr;
        fetchedWithdrawals = adminData || [];
      } else {
        fetchedWithdrawals = directData || [];
      }

      if (fetchedWithdrawals.length > 0) {
        const sellerIds = Array.from(new Set(fetchedWithdrawals.map((w) => w.seller_id)));
        try {
          const { data: profiles } = await primaryClient
            .from("profiles")
            .select("id, username, first_name, last_name, phone_number, available_balance")
            .in("id", sellerIds);

          const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
          fetchedWithdrawals = fetchedWithdrawals.map((w) => ({
            ...w,
            seller: profileMap.get(w.seller_id) || null,
          }));
        } catch {
          // Non-blocking
        }
      }
    }

    const emailMap = await listAllAuthEmails(adminSupabase);
    if (emailMap.size > 0) {
      fetchedWithdrawals = fetchedWithdrawals.map((w) => {
        const sellerEmail = emailMap.get(w.seller_id) || "";
        return {
          ...w,
          seller: {
            ...(w.seller || {}),
            email: sellerEmail || w.seller?.email || "",
          },
        };
      });
    }

    return NextResponse.json(
      {
        withdrawals: fetchedWithdrawals || [],
        b2cConfigured: isMpesaB2CConfigured(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("GET /api/admin/withdrawals fatal:", error);
    return NextResponse.json({ error: error.message || "Failed to load withdrawals" }, { status: 500 });
  }
}

const updateWithdrawalSchema = z.object({
  withdrawalId: z.string().uuid(),
  status: z.enum(["pending", "processing", "completed", "rejected"]),
  failureReason: z.string().trim().max(1000).optional(),
  manualReference: z.string().trim().max(64).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const parsed = updateWithdrawalSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid parameters", details: parsed.error.format() }, { status: 400 });
    }

    // A pending legacy withdrawal may have an unrecorded manual payout or a
    // B2C attempt reverted after a lost initiation response. A processing
    // request may already have reached Safaricom. Neither an operator button
    // nor a timeout proves that another transfer, wallet restoration, or
    // manual "paid" status is safe. Keep reserved funds untouched until a
    // statement-backed, atomic reconciliation protocol is rehearsed. The
    // unapplied DB guard repeats this at the write boundary for older apps.
    return NextResponse.json({
      error: "Seller payout dispatch and manual paid/rejected decisions are paused. Do not resend B2C, pay manually, or restore the reserved balance. Reconcile the provider statement and withdrawal ID with finance.",
    }, { status: 409, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({
      error: "Withdrawal status is uncertain. Do not resend a payout or restore funds; reconcile with finance.",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
