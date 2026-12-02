import type { SupabaseClient } from "@supabase/supabase-js";

/** Record provider evidence without inferring a payout or restoring a wallet. */
export async function recordPayoutReconciliationEvent(
  admin: SupabaseClient,
  details: {
    withdrawalId: string | null;
    source: "b2c_result" | "b2c_queue_timeout";
    resultCode?: number | null;
    resultDescription?: string;
    conversationId?: string | null;
    originatorId?: string | null;
    transactionId?: string | null;
    reason: string;
  }
): Promise<boolean> {
  try {
    const { error } = await admin.from("audit_logs").insert({
      action: "B2C_PAYOUT_RECONCILIATION_REQUIRED",
      resource_type: "seller_withdrawals",
      resource_id: details.withdrawalId ?? "unmatched",
      changes: {
        source: details.source,
        reason: details.reason,
        result_code: details.resultCode ?? null,
        result_description: (details.resultDescription || "").slice(0, 300),
        conversation_id: details.conversationId ?? null,
        originator_id: details.originatorId ?? null,
        transaction_id: details.transactionId ?? null,
        wallet_restored: false,
        ledger_settled: false,
      },
    });
    if (error) console.error("B2C reconciliation evidence could not be recorded:", error.code);
    return !error;
  } catch (error) {
    console.error("B2C reconciliation evidence could not be recorded:",
      error instanceof Error ? error.message : "unknown");
    return false;
  }
}

export function payoutProviderIdsMatch(
  withdrawal: { b2c_conversation_id?: string | null; b2c_originator_conversation_id?: string | null },
  conversationId: string | null,
  originatorId: string | null
): boolean {
  // Explicit withdrawalId in the signed URL helps a callback that arrives
  // before attach_b2c_conversation_id. Once either ID is stored, it cannot be
  // overridden or ignored by a callback for a different B2C request.
  return Boolean(conversationId || originatorId) &&
    (!withdrawal.b2c_conversation_id || withdrawal.b2c_conversation_id === conversationId) &&
    (!withdrawal.b2c_originator_conversation_id || withdrawal.b2c_originator_conversation_id === originatorId);
}
