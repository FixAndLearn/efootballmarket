import { decryptCredential, encryptCredential } from "@/lib/encryption/crypto";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { sendBuyerCredentialsDeliveredWhatsApp, sendSellerFundsReleasedWhatsApp } from "@/lib/whatsapp/notifications";
import { AccountDelivery, EscrowAccount, EscrowState } from "@/types/database";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { SupabaseClient } from "@supabase/supabase-js";

export class SecureEscrowReleaseUnavailableError extends Error {
  constructor() {
    super("Secure escrow release is temporarily unavailable. No ledger fallback was attempted; contact support.");
    this.name = "SecureEscrowReleaseUnavailableError";
  }
}

export class SecureEscrowDisputeUnavailableError extends Error {
  constructor() {
    super("Secure dispute handling is temporarily unavailable. No balance update was attempted; contact support.");
    this.name = "SecureEscrowDisputeUnavailableError";
  }
}

export interface OpenEscrowDisputeResult {
  disputeId: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  orderNumber: string;
  wasCompleted: boolean;
  description: string;
  listingTitle: string | null;
  idempotent: boolean;
}

export interface DeliverySubmissionPayload {
  orderId: string;
  sellerId: string;
  konamiEmail: string;
  konamiPassword: string;
  backupCodes?: string;
  transferInstructions?: string;
  sellerIp?: string;
  deliverySide?: "seller" | "buyer";
}

export interface DecryptedCredentials {
  konamiEmail: string;
  konamiPassword: string;
  backupCodes: string | null;
  transferInstructions: string | null;
  deliveredAt: string;
}

/** Share of the seller's net amount paid at confirmation. */
export const RECALL_INITIAL_RELEASE_PCT = 0.8;

/**
 * Days the remainder stays held after confirmation. PlayerSells allows 30,
 * G2G 14, Eldorado 5-14, PlayerAuctions 7/14/30. Seven is the shortest window
 * that still covers the "sold it, waited a week, recovered it" pattern.
 */
export const RECALL_WINDOW_DAYS = 7;

export class EscrowService {
  constructor(private supabase: SupabaseClient) {}

  /**
   * Helper to verify if a user has admin privileges via user_roles or profiles.
   */
  private async checkIsAdmin(userId: string): Promise<boolean> {
    try {
      const { data: userRoles } = await this.supabase
        .from("user_roles")
        .select("role_id")
        .eq("user_id", userId)
        .in("role_id", ["admin", "super_admin"])
        .limit(1);

      if (userRoles && userRoles.length > 0) {
        return true;
      }
    } catch {
      // Ignore error if user_roles table is being queried
    }

    try {
      const { data: rpcRow } = await this.supabase.rpc("get_my_profile");
      const own = Array.isArray(rpcRow) ? rpcRow[0] ?? null : rpcRow ?? null;
      if (own && own.id === userId && (own.role === "admin" || own.role === "super_admin")) {
        return true;
      }
    } catch {
      // Fall back to direct profile lookup if called with service role on behalf of another user
    }

    try {
      const { data: profile } = await this.supabase
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .single();

      if (profile && (profile.role === "admin" || profile.role === "super_admin")) {
        return true;
      }
    } catch {
      // Ignore if profiles doesn't allow direct role column select
    }

    return false;
  }

  /**
   * Seller (or Swap Buyer) submits encrypted account credentials via AES-256-GCM.
   */
  async submitDelivery(payload: DeliverySubmissionPayload): Promise<void> {
    const {
      orderId,
      sellerId: actorId,
      konamiEmail,
      konamiPassword,
      backupCodes,
      transferInstructions,
      sellerIp,
      deliverySide = "seller",
    } = payload;

    // Verify order exists
    const { data: order, error: orderError } = await this.supabase
      .from("orders")
      .select("id, seller_id, buyer_id, order_number, status, total_amount, order_type, listing:listings!listing_id(title)")
      .eq("id", orderId)
      .single();

    if (orderError || !order) {
      throw new Error("Order not found.");
    }

    if (order.order_type !== "purchase") {
      // Existing swap vault records stay available to support, but no new
      // account may be put at risk while the two-listing settlement is paused.
      throw new Error("Swap credential delivery is paused. Do not share another account; contact the Escrow Desk about this order.");
    }
    if (deliverySide !== "seller") {
      throw new Error("Buyer-side credential delivery is unavailable for purchase orders.");
    }
    if (order.seller_id !== actorId) {
      const isAdmin = await this.checkIsAdmin(actorId);
      if (!isAdmin) {
        throw new Error("Unauthorized. Only the assigned seller can deliver credentials.");
      }
    }
    if (!["escrow_locked", "seller_delivered"].includes(order.status)) {
      throw new Error(`Cannot deliver credentials when order is in '${order.status}' status. Escrow must be locked.`);
    }

    // Establish policy BEFORE storing credentials: a missing settings row
    // must never start an inspection using a shorter fallback deadline.
    const settings = await getPlatformSettings(this.supabase, { fresh: true });
    if (settings.source !== "database") {
      throw new Error("The buyer inspection window cannot be verified. Delivery was not recorded; please retry later.");
    }
    const inspectionHours = settings.escrowInspectionHours;

    // Encrypt credentials
    const encryptedEmail = encryptCredential(konamiEmail);
    const encryptedPassword = encryptCredential(konamiPassword);
    const encryptedBackup = backupCodes ? encryptCredential(backupCodes) : null;
    const nowIso = new Date().toISOString();

    // Save or update delivery in vault keyed by (order_id, delivery_side)
    const { error: deliveryError } = await this.supabase
      .from("account_deliveries")
      .upsert(
        {
          order_id: orderId,
          delivery_side: deliverySide,
          encrypted_konami_email: encryptedEmail,
          encrypted_konami_password: encryptedPassword,
          encrypted_backup_codes: encryptedBackup,
          transfer_instructions: transferInstructions || null,
          seller_ip: sellerIp || null,
          delivered_at: nowIso,
        },
        { onConflict: "order_id,delivery_side" }
      );

    if (deliveryError) {
      console.error("Failed to save delivery credentials:", deliveryError.message);
      throw new Error("Failed to save delivery credentials securely. Please retry.");
    }

    // Use the verified database policy captured before the vault write.
    const inspectionDeadline = new Date(
      Date.now() + inspectionHours * 60 * 60 * 1000
    ).toISOString();

    // A re-delivery must not downgrade an order that is already under buyer
    // inspection. Compare-and-swap protects against a dispute/release that
    // happened after the initial read. The two writes are still not atomic;
    // a partial failure requires an operator rather than a blind retry.
    const expectedEscrowState = order.status === "escrow_locked"
      ? "waiting_for_seller" : order.status;
    const nextEscrowState = order.status === "escrow_locked"
      ? "seller_delivered" : order.status;
    const { data: updatedEscrow, error: escrowStateError } = await this.supabase
      .from("escrow_accounts")
      .update({
        escrow_state: nextEscrowState,
        inspection_deadline: inspectionDeadline,
        delivered_at: nowIso,
      })
      .eq("order_id", orderId)
      .eq("escrow_state", expectedEscrowState)
      .select("order_id")
      .maybeSingle();

    if (escrowStateError || !updatedEscrow) {
      console.error("Failed to advance escrow to seller_delivered:", escrowStateError?.message || "escrow state changed");
      throw new Error("Credentials saved but the escrow state changed. Contact support before retrying.");
    }

    const { data: updatedOrder, error: orderUpdateError } = await this.supabase
      .from("orders")
      .update({
        status: nextEscrowState,
        updated_at: nowIso,
      })
      .eq("id", orderId)
      .eq("status", order.status)
      .select("id")
      .maybeSingle();

    if (orderUpdateError || !updatedOrder) {
      console.error("Failed to advance order to seller_delivered:", orderUpdateError?.message || "order state changed");
      throw new Error("Credentials saved but the order state changed. Contact support before retrying.");
    }

    // Notify buyer that credentials are ready for inspection
    if (order.buyer_id) {
      try {
        await this.supabase.from("notifications").insert({
          recipient_id: order.buyer_id,
          type: "order_update",
          title: "Account Credentials Delivered!",
          message: `Seller has securely delivered the Konami ID credentials for order #${order.order_number}. Please inspect the account and confirm receipt within ${inspectionHours} hours.`,
          action_url: `/orders/${orderId}`,
          is_read: false,
        });

        // Buyer credentials-delivered WhatsApp notice removed with the WhatsApp
        // transport. The profile lookup that fed it is gone too: a SELECT plus
        // an if-block whose only purpose was to call a function that cannot
        // send was pure latency on the escrow release path.
        //
        // The in-app insert above is now the buyer's only signal on this path.
        // There is no email here. If WhatsApp stays off, this is where a
        // resend notice belongs.
      } catch (notifErr) {
        console.warn("Failed to notify buyer:", notifErr);
      }
    }

    // Dispatch automated WhatsApp alert to admin support desk
    dispatchAdminWhatsAppAlert({
      eventType: "CREDENTIALS_DELIVERED",
      orderId,
      orderNumber: order.order_number,
      listingTitle: (order as any)?.listing?.title || "eFootball Squad",
      amount: Number(order.total_amount) || 0,
    }).catch((err) => console.error("Admin credentials delivered alert error:", err));
  }

  /**
   * Strictly decrypts credentials for authorized order parties or admin.
   * Enforces status checks, lockout rules, audit logging, and retention checks.
   */
  async revealCredentials(
    orderId: string,
    requesterId: string,
    deliverySide: "seller" | "buyer" = "seller"
  ): Promise<DecryptedCredentials> {
    const { data: order } = await this.supabase
      .from("orders")
      .select("id, buyer_id, seller_id, order_number, status, order_type")
      .eq("id", orderId)
      .single();

    if (!order) {
      throw new Error("Order not found.");
    }

    const isBuyer = order.buyer_id === requesterId;
    const isSeller = order.seller_id === requesterId;
    let isAdmin = false;

    if (!isBuyer && !isSeller) {
      isAdmin = await this.checkIsAdmin(requesterId);
      if (!isAdmin) {
        throw new Error("Unauthorized access to account credentials.");
      }
    }

    if (deliverySide === "buyer" && order.order_type !== "swap") {
      throw new Error("Buyer-side credentials exist only on swap orders.");
    }

    // Access Control Defect Fix 1: Disallow revealing credentials for cancelled or refunded orders
    if (order.status === "cancelled" || order.status === "refunded") {
      throw new Error("Credentials cannot be accessed for cancelled or refunded orders.");
    }

    // Access Control Defect Fix 2: Disallow revealing credentials prior to delivery
    if (
      order.status === "payment_pending" ||
      (order.status as string) === "pending_payment" ||
      (deliverySide === "seller" && order.status === "escrow_locked")
    ) {
      throw new Error("Credentials have not been delivered for inspection yet.");
    }

    // Access Control Defect Fix 3: Lock out seller once order is completed
    if (isSeller && deliverySide === "seller" && order.status === "completed") {
      throw new Error("Access expired. Order is completed and account ownership has transferred.");
    }
    if (isBuyer && deliverySide === "buyer" && order.status === "completed") {
      throw new Error("Access expired. Swap order is completed.");
    }

    // Access Control Defect Fix 4: Audit log for administrative decryption access (never logging credentials)
    if (isAdmin && !isBuyer && !isSeller) {
      try {
        await this.supabase.from("audit_logs").insert({
          actor_id: requesterId,
          action: "ADMIN_CREDENTIAL_REVEAL",
          resource_type: "account_deliveries",
          resource_id: orderId,
          changes: {
            order_id: orderId,
            delivery_side: deliverySide,
            order_number: order.order_number,
            order_status: order.status,
            accessed_at: new Date().toISOString(),
          },
        });
      } catch (auditErr) {
        console.error("Failed to write credential reveal audit log:", (auditErr as Error)?.message || "Unknown error");
      }
    }

    const { data: delivery, error } = await this.supabase
      .from("account_deliveries")
      .select("*")
      .eq("order_id", orderId)
      .eq("delivery_side", deliverySide)
      .maybeSingle();

    if (error || !delivery) {
      throw new Error(
        deliverySide === "buyer"
          ? "The swap buyer has not delivered their trade-in credentials yet."
          : "Credentials have not been delivered by the seller yet."
      );
    }

    // Purged / Null Check: Handle cases where credentials have been purged under retention policy
    if (!delivery.encrypted_konami_email || !delivery.encrypted_konami_password) {
      throw new Error("Account credentials have expired and were purged from the vault.");
    }

    return {
      konamiEmail: decryptCredential(delivery.encrypted_konami_email),
      konamiPassword: decryptCredential(delivery.encrypted_konami_password),
      backupCodes: delivery.encrypted_backup_codes ? decryptCredential(delivery.encrypted_backup_codes) : null,
      transferInstructions: delivery.transfer_instructions,
      deliveredAt: delivery.delivered_at,
    };
  }

  /**
   * Buyer confirms receipt and releases funds to seller.
   */
  async confirmAndRelease(orderId: string, buyerId: string): Promise<void> {
    const { data: order } = await this.supabase
      .from("orders")
      .select("id, buyer_id, seller_id, order_number, listing_id, status, order_type, total_amount, seller_net_amount, listing:listings!listing_id(title)")
      .eq("id", orderId)
      .single();

    if (!order) {
      throw new Error("Order not found.");
    }
    if (order.order_type !== "purchase") {
      throw new Error("Swap top-up release is paused until both listings and the dual-vault exchange are settled atomically.");
    }

    if (order.buyer_id !== buyerId) {
      const isAdmin = await this.checkIsAdmin(buyerId);
      if (!isAdmin) {
        throw new Error("Unauthorized. Only the buyer can confirm release.");
      }
    }

    const isCallerAdmin =
      order.buyer_id !== buyerId ? await this.checkIsAdmin(buyerId) : false;

    const releasableStatuses = isCallerAdmin
      ? ["seller_delivered", "buyer_reviewing", "escrow_locked"]
      : ["seller_delivered", "buyer_reviewing"];

    if (!releasableStatuses.includes(order.status)) {
      throw new Error(
        `Cannot release funds while order is in '${order.status}' status. Payment must be locked and credentials delivered first.`
      );
    }

    // Confirmation no longer pays the seller in full. It releases the initial
    // portion (80% by default) and opens a recall window; the remainder stays in
    // the seller's escrow balance until that window closes with no upheld claim.
    //
    // Rationale is in COMPETITOR-RESEARCH.md: seller recovers the Konami ID on
    // day 20 after being paid on day 2 was the single most common fraud in this
    // category, and every comparable marketplace holds a post-sale window.
    // Legacy full-release and remainder-release RPCs are not safe shortcuts:
    // no staff or timer path may credit the rest without reconciliation.
    try {
      const { error: rpcError } = await this.supabase.rpc("confirm_and_open_recall_window", {
        p_order_id: orderId,
        p_performed_by: buyerId,
        p_initial_release_pct: RECALL_INITIAL_RELEASE_PCT,
        p_window_days: RECALL_WINDOW_DAYS,
      });

      if (rpcError) {
        console.error("Secure escrow release RPC failed; no direct ledger fallback was attempted.");
        throw new SecureEscrowReleaseUnavailableError();
      }
    } catch (error) {
      if (error instanceof SecureEscrowReleaseUnavailableError) throw error;
      console.error("Secure escrow release RPC could not be reached; no direct ledger fallback was attempted.");
      throw new SecureEscrowReleaseUnavailableError();
    }

    // Set buyer_confirmed_at on account_deliveries
    await this.supabase
      .from("account_deliveries")
      .update({ buyer_confirmed_at: new Date().toISOString() })
      .eq("order_id", orderId);

    // Dispatch external SMS & WhatsApp notification to seller
    try {
      const { data: sellerProf } = await this.supabase
        .from("profiles")
        .select("phone_number")
        .eq("id", order.seller_id)
        .single();

      if (sellerProf?.phone_number) {
        sendSellerFundsReleasedWhatsApp(
          sellerProf.phone_number,
          order.order_number,
          Number(order.seller_net_amount || order.total_amount || 0)
        ).catch((e) => console.warn("Seller funds released WhatsApp notice:", e));

      }
    } catch (e) {
      console.warn("Failed to send seller payout alert:", e);
    }

    // Dispatch automated WhatsApp alert to admin support desk
    dispatchAdminWhatsAppAlert({
      eventType: "ESCROW_RELEASED",
      orderId,
      orderNumber: order.order_number,
      listingTitle: (order as any)?.listing?.title || "eFootball Squad",
      amount: Number(order.seller_net_amount || order.total_amount || 0),
    }).catch((err) => console.error("Admin escrow released alert error:", err));
  }

  /**
   * Opens a dispute and pauses a pre-release order in one database transaction.
   * Post-release reports never move seller balances automatically.
   */
  async openDispute(
    orderId: string,
    openedBy: string,
    reason: string,
    description: string
  ): Promise<OpenEscrowDisputeResult> {
    const { data: order, error: orderError } = await this.supabase
      .from("orders")
      .select("id, buyer_id, seller_id")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError || !order) {
      throw new Error("Order not found.");
    }

    if (order.buyer_id !== openedBy && order.seller_id !== openedBy) {
      const isAdmin = await this.checkIsAdmin(openedBy);
      if (!isAdmin) {
        throw new Error("Unauthorized to dispute this order.");
      }
    }

    const cleanDescription = description
      .replace(/^\[POST-RELEASE DISPUTE\]\s*/i, "")
      .trim();
    if (cleanDescription.length < 10) {
      throw new Error("Please provide a detailed description of the dispute.");
    }

    let rpcResult: any;
    try {
      const { data, error } = await this.supabase.rpc("open_escrow_dispute", {
        p_order_id: orderId,
        p_opened_by: openedBy,
        p_reason: reason,
        p_description: cleanDescription,
      });
      if (error) throw error;
      rpcResult = data;
    } catch (error: any) {
      if (error?.code === "P0001" && typeof error.message === "string") {
        throw new Error(error.message);
      }
      console.error("Atomic escrow dispute RPC failed; no direct balance update was attempted.");
      throw new SecureEscrowDisputeUnavailableError();
    }

    if (
      !rpcResult?.dispute_id ||
      !rpcResult?.order_id ||
      !rpcResult?.buyer_id ||
      !rpcResult?.seller_id ||
      !rpcResult?.order_number ||
      typeof rpcResult.description !== "string" ||
      typeof rpcResult.was_completed !== "boolean" ||
      typeof rpcResult.idempotent !== "boolean"
    ) {
      console.error("Atomic escrow dispute RPC returned an invalid result.");
      throw new SecureEscrowDisputeUnavailableError();
    }

    const result: OpenEscrowDisputeResult = {
      disputeId: rpcResult.dispute_id,
      orderId: rpcResult.order_id,
      buyerId: rpcResult.buyer_id,
      sellerId: rpcResult.seller_id,
      orderNumber: rpcResult.order_number,
      wasCompleted: rpcResult.was_completed,
      description: rpcResult.description,
      listingTitle: rpcResult.listing_title || null,
      idempotent: Boolean(rpcResult.idempotent),
    };

    if (!result.idempotent) {
      const otherPartyId = openedBy === result.buyerId ? result.sellerId : result.buyerId;
      if (otherPartyId) {
        try {
          const { error: notificationError } = await this.supabase.from("notifications").insert({
            recipient_id: otherPartyId,
            type: "order_update",
            title: result.wasCompleted ? "Post-Release Dispute Review Opened" : "Escrow Dispute Opened",
            message: result.wasCompleted
              ? `A post-release dispute was opened for order #${result.orderNumber}. Moderators will review the evidence. This does not automatically hold seller funds or reverse an M-Pesa transfer already sent; any reimbursement is a separate manual decision.`
              : `A dispute was opened for order #${result.orderNumber}. Seller-balance release is paused while a moderator reviews the case.`,
            action_url: `/orders/${orderId}`,
            is_read: false,
          });
          if (notificationError) console.warn("Failed to record dispute notification.");
        } catch {
          console.warn("Failed to send dispute notification.");
        }
      }

      dispatchAdminWhatsAppAlert({
        eventType: result.wasCompleted ? "POST_RELEASE_DISPUTE_OPENED" : "DISPUTE_OPENED",
        orderId,
        orderNumber: result.orderNumber,
        listingTitle: result.listingTitle || "eFootball Squad",
        details: `${reason}: ${result.description}`,
      }).catch(() => console.warn("Admin dispute alert dispatch failed."));
    }

    return result;
  }

  /**
   * Buyer reports that the account was taken back by the seller.
   *
   * This never moves money. It freezes the held portion and puts the order in
   * front of an admin, which is the whole point: the window exists so a report
   * arrives while funds are still recoverable.
   */
  async openRecallClaim(params: {
    orderId: string;
    claimantId: string;
    description: string;
    evidenceUrls?: string[];
    konamiNoticeReference?: string;
  }): Promise<string> {
    const { data, error } = await this.supabase.rpc("open_reserved_account_recall_claim", {
      p_order_id: params.orderId,
      p_claimant_id: params.claimantId,
      p_description: params.description,
      p_evidence_urls: params.evidenceUrls ?? [],
      p_konami_notice_reference: params.konamiNoticeReference ?? null,
    });

    if (error) {
      throw new Error(error.message || "Could not file the account-recovery report.");
    }
    return data as string;
  }

  /**
   * Release the held remainder after the account-recovery window closes clean.
   *
   * Reopened 2026-12-04. The atomic release_escrow_remainder RPC locks the order
   * and escrow, refuses disputed orders and open recall claims, and credits the
   * seller ledger in one transaction. The guard_escrow_release_proof trigger
   * additionally requires the recall deadline to have elapsed and the RPC's
   * internal-ledger marker, so neither staff nor the scheduled job can release
   * early or bypass the hold. Swap remainders stay gated separately.
   */
  async releaseRemainder(orderId: string, performedBy: string | null): Promise<void> {
    const { error } = await this.supabase.rpc("release_escrow_remainder", {
      p_order_id: orderId,
      p_performed_by: performedBy,
    });
    if (error) {
      throw new Error(error.message || "Could not release held funds.");
    }
  }
}
