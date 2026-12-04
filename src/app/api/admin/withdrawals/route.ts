import {
  isMpesaB2CConfigured,
  listAllAuthEmails,
  requireAdminContext,
  writeAdminAuditLog,
} from "@/lib/security/adminApi";
import { sendSellerWithdrawalStatusWhatsApp } from "@/lib/whatsapp/notifications";
import { recordPayoutReconciliationEvent } from "@/lib/withdrawals/payoutReconciliation";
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
    const parsed = updateWithdrawalSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid parameters", details: parsed.error.format() }, { status: 400 });
    }

    const { withdrawalId, status, failureReason, manualReference } = parsed.data;
    if (status === "pending") {
      return NextResponse.json(
        { error: "A withdrawal cannot be returned to pending. An in-flight payout stays processing until the provider callback or statement reconciliation settles it." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const cleanRef = manualReference
      ? manualReference.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 64)
      : "";

    const { data: current, error: readError } = await adminSupabase
      .from("seller_withdrawals")
      .select("id, status, seller_id, amount, phone_number, b2c_transaction_id")
      .eq("id", withdrawalId)
      .maybeSingle();
    if (readError) {
      return NextResponse.json({ error: "Withdrawal record could not be read. No balance or status was changed." }, { status: 503 });
    }
    if (!current) {
      return NextResponse.json({ error: "Withdrawal not found." }, { status: 404 });
    }

    const amount = Number(current.amount || 0);
    const sellerId = current.seller_id as string;
    const phone = current.phone_number as string;

    const notifySeller = async (title: string, message: string) => {
      try {
        const { error } = await adminSupabase.from("notifications").insert({
          recipient_id: sellerId, type: "order_update", title, message,
          action_url: "/seller/earnings", is_read: false,
        });
        if (error) console.warn("Seller withdrawal notification was not recorded.");
      } catch {
        console.warn("Seller withdrawal notification dispatch failed.");
      }
    };

    // ---- Manual completion: the operator already sent the M-Pesa transfer ----
    if (status === "completed") {
      if (cleanRef.length < 4) {
        return NextResponse.json(
          { error: "A valid M-Pesa transaction reference (at least 4 characters) is required to mark a payout paid." },
          { status: 400 }
        );
      }
      if (current.status === "processing" || current.status === "rejected") {
        return NextResponse.json(
          { error: "Only a pending request may be marked paid manually. An in-flight B2C payout settles via the provider callback, and a terminal request cannot be reopened." },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      const { data: result, error } = await adminSupabase.rpc("complete_seller_withdrawal_manual", {
        p_withdrawal_id: withdrawalId,
        p_reviewed_by: user.id,
        p_reference: cleanRef,
        p_note: failureReason || null,
      });
      if (error) {
        const conflict = /only a pending|state changed|not found|terminal/i.test(error.message);
        return NextResponse.json(
          { error: conflict
            ? "This request is not a pending withdrawal that can be marked paid manually. In-flight B2C payouts settle via the provider callback; reconcile the statement first."
            : "Manual completion could not be confirmed. Check the withdrawal and audit before retrying; do not resend the transfer." },
          { status: conflict ? 409 : 503 }
        );
      }
      const changed = Boolean((result as any)?.changed);
      if (changed) {
        await writeAdminAuditLog(adminSupabase, {
          actorId: user.id, actorEmail: user.email, action: "WITHDRAWAL_COMPLETED",
          resourceType: "seller_withdrawals", resourceId: withdrawalId,
          changes: { seller_id: sellerId, amount, manualReference: cleanRef, mode: "manual" }, req,
        });
        await notifySeller("Withdrawal Marked Paid",
          `An administrator marked your withdrawal of KES ${amount.toLocaleString()} as paid (Ref: ${cleanRef}) after manual handling. Check your M-Pesa SMS and contact support if it has not arrived.`);
        if (phone) {
          sendSellerWithdrawalStatusWhatsApp(phone, amount, "completed", failureReason)
            .catch(() => console.warn("Seller withdrawal WhatsApp notification failed."));
        }
      }
      return NextResponse.json({
        success: true,
        message: changed ? `Withdrawal marked paid (Ref: ${cleanRef}).` : `Withdrawal is already completed; no further balance update was made.`,
        changed,
      });
    }

    // ---- Rejection: only a never-dispatched pending request ----
    if (status === "rejected") {
      if (current.status !== "pending") {
        return NextResponse.json(
          { error: "Only a never-dispatched pending request may be rejected. An in-flight payout is not proof that no transfer occurred; reconcile the Safaricom statement before changing it." },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      const { data: result, error } = await adminSupabase.rpc("review_seller_withdrawal", {
        p_withdrawal_id: withdrawalId,
        p_status: "rejected",
        p_reviewed_by: user.id,
        p_failure_reason: failureReason || null,
      });
      if (error) {
        return NextResponse.json(
          { error: "Withdrawal rejection and balance restoration could not be completed atomically. No manual balance fallback was attempted." },
          { status: 503 }
        );
      }
      const changed = Boolean((result as any)?.changed);
      const restored = Boolean((result as any)?.balance_restored);
      if (changed) {
        await writeAdminAuditLog(adminSupabase, {
          actorId: user.id, actorEmail: user.email, action: "WITHDRAWAL_REJECTED",
          resourceType: "seller_withdrawals", resourceId: withdrawalId,
          changes: { seller_id: sellerId, amount, failureReason: failureReason || null, balance_restored: restored }, req,
        });
        await notifySeller("Withdrawal Rejected",
          `Your withdrawal request of KES ${amount.toLocaleString()} was rejected.${restored ? " The reserved amount was restored to your available balance." : " Check your available balance or contact support."}${failureReason ? ` Reason: ${failureReason}` : ""}`);
        if (phone) {
          sendSellerWithdrawalStatusWhatsApp(phone, amount, "rejected", failureReason)
            .catch(() => console.warn("Seller withdrawal WhatsApp notification failed."));
        }
      }
      return NextResponse.json({
        success: true,
        message: changed
          ? restored ? "Withdrawal rejected and the reserved balance was restored atomically." : "Withdrawal rejected. Check the available balance or contact support."
          : "Withdrawal is already rejected; no further balance update was made.",
        changed,
      });
    }

    // ---- B2C dispatch (only when configured) ----
    if (status === "processing") {
      if (!isMpesaB2CConfigured()) {
        return NextResponse.json(
          { error: "Automated M-Pesa B2C dispatch is not configured. Pay the seller manually and mark the request paid with its M-Pesa reference, or reject the pending request." },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (current.status !== "pending") {
        return NextResponse.json(
          { error: "Only a pending request may be dispatched for B2C." },
          { status: 409 }
        );
      }
      const { mpesaClient } = await import("@/lib/mpesa/client");
      if (!mpesaClient.hasProtectedDarajaCallbackUrl() && process.env.MPESA_ENV === "production") {
        return NextResponse.json(
          { error: "M-Pesa callback URL is not protected by MPESA_WEBHOOK_SECRET; refusing to start a payout that could not be reconciled." },
          { status: 503 }
        );
      }
      const { data: result, error } = await adminSupabase.rpc("review_seller_withdrawal", {
        p_withdrawal_id: withdrawalId,
        p_status: "processing",
        p_reviewed_by: user.id,
        p_failure_reason: null,
      });
      if (error) {
        return NextResponse.json(
          { error: "Withdrawal could not be moved to processing atomically. No payout was started." },
          { status: 503 }
        );
      }
      if ((result as any)?.changed) {
        try {
          const payout = await mpesaClient.initiateB2CPayout({
            phoneNumber: phone, amount, remarks: `Payout ${withdrawalId}`,
            occasion: "SellerWithdrawal", withdrawalId,
          });
          const conversationId = payout?.ConversationID ?? null;
          const originatorId = payout?.OriginatorConversationID ?? null;
          if (!conversationId) throw new Error("Daraja accepted no ConversationID for this payout.");
          const { error: attachError } = await adminSupabase.rpc("attach_b2c_conversation_id", {
            p_withdrawal_id: withdrawalId,
            p_b2c_conversation_id: conversationId,
            p_b2c_originator_conversation_id: originatorId,
          });
          if (attachError) {
            console.error("B2C transfer initiated but conversation id could not be stored:", conversationId, attachError.message);
          }
        } catch (payoutError) {
          // The initiation response was lost or rejected. A timeout is NOT proof
          // that no transfer occurred, so do not revert to pending or restore the
          // reserve. Hold the request as processing and record the evidence for
          // statement reconciliation.
          const reason = payoutError instanceof Error ? payoutError.message : "M-Pesa payout initiation failed";
          console.error("B2C payout initiation uncertain; holding as processing.", reason);
          await recordPayoutReconciliationEvent(adminSupabase, {
            withdrawalId, source: "b2c_result", conversationId: null, originatorId: null,
            resultDescription: reason, reason: "dispatch_initiation_uncertain",
          });
          return NextResponse.json(
            { error: `Payout initiation was uncertain: ${reason} The request is held as processing and no balance was changed. Reconcile the Safaricom statement before retrying or completing it manually.` },
            { status: 502, headers: { "Cache-Control": "no-store" } }
          );
        }
        await writeAdminAuditLog(adminSupabase, {
          actorId: user.id, actorEmail: user.email, action: "WITHDRAWAL_PROCESSING",
          resourceType: "seller_withdrawals", resourceId: withdrawalId,
          changes: { seller_id: sellerId, amount, phone_number: phone }, req,
        });
        await notifySeller("Withdrawal Processing",
          `Your withdrawal request of KES ${amount.toLocaleString()} is being processed via M-Pesa B2C.`);
      }
      return NextResponse.json({
        success: true,
        message: (result as any)?.changed
          ? "M-Pesa B2C payout initiated and queued for settlement callback."
          : "Withdrawal is already processing; no new payout was started.",
        changed: Boolean((result as any)?.changed),
      });
    }

    return NextResponse.json({ error: "Unsupported withdrawal action." }, { status: 400 });
  } catch (error: any) {
    console.error("PATCH /api/admin/withdrawals error:", error?.message);
    return NextResponse.json(
      { error: "Withdrawal status is uncertain. Do not resend a payout or restore funds; reconcile with finance." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
