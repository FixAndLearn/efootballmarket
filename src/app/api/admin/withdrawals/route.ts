import {
  isMpesaB2CConfigured,
  listAllAuthEmails,
  requireAdminContext,
  writeAdminAuditLog,
} from "@/lib/security/adminApi";
import { sendSellerWithdrawalStatusWhatsApp } from "@/lib/whatsapp/notifications";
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
    const { user, admin: adminSupabase } = ctx;

    const json = await req.json();
    const parsed = updateWithdrawalSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid parameters", details: parsed.error.format() }, { status: 400 });
    }

    const { withdrawalId, status, failureReason, manualReference } = parsed.data;
    const cleanRef = manualReference
      ? manualReference.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 64)
      : "";

    const { data: review, error: reviewError } = await adminSupabase.rpc(
      "review_seller_withdrawal",
      {
        p_withdrawal_id: withdrawalId,
        p_status: status,
        p_reviewed_by: user.id,
        p_failure_reason: failureReason || null,
      }
    );

    if (reviewError) {
      console.error("Atomic seller withdrawal review failed.");
      return NextResponse.json(
        { error: "Withdrawal status and balance could not be safely updated. No manual balance fallback was attempted." },
        { status: 503 }
      );
    }

    const result = review as {
      id?: string;
      seller_id?: string;
      amount?: number | string;
      phone_number?: string;
      status?: string;
      changed?: boolean;
      balance_restored?: boolean;
    } | null;

    if (!result?.id || result.status !== status || !result.seller_id) {
      console.error("Atomic seller withdrawal review returned an invalid result.");
      return NextResponse.json(
        { error: "Withdrawal status could not be verified. Contact support before retrying." },
        { status: 503 }
      );
    }

    if (status === "completed" && cleanRef) {
      await adminSupabase
        .from("seller_withdrawals")
        .update({ b2c_transaction_id: cleanRef, updated_at: new Date().toISOString() })
        .eq("id", result.id);
    }

    const payoutAmount = Number(result.amount || 0);

    if (status === "processing" && result.changed && result.phone_number) {
      try {
        const { mpesaClient } = await import("@/lib/mpesa/client");

        if (!mpesaClient.hasProtectedDarajaCallbackUrl() && process.env.MPESA_ENV === "production") {
          throw new Error(
            "M-Pesa callback URL is not protected by MPESA_WEBHOOK_SECRET; refusing to start a payout that could not be reconciled."
          );
        }

        const payout = await mpesaClient.initiateB2CPayout({
          phoneNumber: result.phone_number,
          amount: payoutAmount,
          remarks: `Payout ${result.id}`,
          occasion: "SellerWithdrawal",
          withdrawalId: result.id,
        });

        const conversationId = payout?.ConversationID ?? null;
        const originatorId = payout?.OriginatorConversationID ?? null;

        if (!conversationId) {
          throw new Error("Daraja accepted no ConversationID for this payout.");
        }

        const { error: attachError } = await adminSupabase.rpc("attach_b2c_conversation_id", {
          p_withdrawal_id: result.id,
          p_b2c_conversation_id: conversationId,
          p_b2c_originator_conversation_id: originatorId,
        });

        if (attachError) {
          console.error(
            "B2C transfer initiated but conversation id could not be stored:",
            conversationId,
            attachError.message
          );
        }
      } catch (payoutError) {
        const reason =
          payoutError instanceof Error ? payoutError.message : "M-Pesa payout initiation failed";
        console.error("B2C payout initiation failed; reverting withdrawal to pending.", reason);

        await adminSupabase
          .rpc("review_seller_withdrawal", {
            p_withdrawal_id: result.id,
            p_status: "pending",
            p_reviewed_by: user.id,
            p_failure_reason: null,
          })
          .then(({ error }: { error: { message: string } | null }) => {
            if (error) console.error("Could not revert withdrawal to pending:", error.message);
          });

        return NextResponse.json(
          {
            error: `Payout could not be started: ${reason} The withdrawal was returned to pending and no balance was changed.`,
          },
          { status: 502 }
        );
      }
    }

    if (result.changed || (status === "completed" && cleanRef)) {
      await writeAdminAuditLog(adminSupabase, {
        actorId: user.id,
        actorEmail: user.email,
        action: `WITHDRAWAL_${status.toUpperCase()}`,
        resourceType: "seller_withdrawals",
        resourceId: result.id,
        changes: {
          seller_id: result.seller_id,
          amount: payoutAmount,
          phone_number: result.phone_number,
          status,
          failureReason: failureReason || null,
          manualReference: cleanRef || null,
          balance_restored: Boolean(result.balance_restored),
        },
        req,
      });
    }

    const amount = Number(result.amount || 0);
    if (result.changed) {
      const message =
        status === "completed"
          ? `An administrator marked your withdrawal of KES ${amount.toLocaleString()} as paid${cleanRef ? ` (Ref: ${cleanRef})` : ""} after manual handling. Check your M-Pesa SMS and contact support if it has not arrived.`
          : status === "rejected"
          ? `Your withdrawal request of KES ${amount.toLocaleString()} was rejected.${result.balance_restored ? " The reserved amount was restored to your available balance." : " Check your available balance or contact support."}${failureReason ? ` Reason: ${failureReason}` : ""}`
          : `Your withdrawal request of KES ${amount.toLocaleString()} is being processed via M-Pesa B2C.`;

      try {
        const { error: notificationError } = await adminSupabase.from("notifications").insert({
          recipient_id: result.seller_id,
          type: "order_update",
          title:
            status === "completed"
              ? "Withdrawal Marked Paid"
              : status === "rejected"
              ? "Withdrawal Rejected"
              : "Withdrawal Processing",
          message,
          action_url: "/seller/earnings",
          is_read: false,
        });
        if (notificationError) console.warn("Seller withdrawal notification was not recorded.");
      } catch {
        console.warn("Seller withdrawal notification dispatch failed.");
      }

      if (result.phone_number && (status === "completed" || status === "rejected")) {
        sendSellerWithdrawalStatusWhatsApp(
          result.phone_number,
          amount,
          status,
          failureReason
        ).catch(() => console.warn("Seller withdrawal WhatsApp notification failed."));
      }
    }

    const responseMessage = !result.changed
      ? status === "completed" && cleanRef
        ? `Saved M-Pesa reference ${cleanRef} on completed payout.`
        : `Withdrawal is already ${status}; no further balance update was made.`
      : status === "completed"
      ? `Withdrawal marked paid${cleanRef ? ` (Ref: ${cleanRef})` : ""}.`
      : status === "rejected"
      ? result.balance_restored
        ? "Withdrawal rejected and the reserved balance was restored atomically."
        : "Withdrawal rejected. Check the available balance or contact support."
      : status === "processing"
      ? "M-Pesa B2C payout initiated and queued for settlement callback."
      : "Withdrawal status updated.";

    return NextResponse.json({ success: true, message: responseMessage, changed: Boolean(result.changed) });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
