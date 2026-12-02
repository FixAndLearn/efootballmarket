import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { isValidUuid, timingSafeCompare } from "@/lib/security/guards";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import {
  payoutProviderIdsMatch,
  recordPayoutReconciliationEvent,
} from "@/lib/withdrawals/payoutReconciliation";

/** A queue timeout is NOT proof a B2C transfer never happened. Preserve the
 * seller's reserved balance and record the callback for finance to reconcile. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const respond = (description: string, status = 200) => NextResponse.json({
  ResultCode: status === 200 ? 0 : 1, ResultDesc: description,
}, { status });

export async function POST(req: NextRequest) {
  const secret = process.env.MPESA_WEBHOOK_SECRET?.trim();
  if (!secret) return respond("Callback authentication is not configured", 503);
  const provided = req.nextUrl.searchParams.get("secret") ||
    req.nextUrl.searchParams.get("token") || req.headers.get("x-webhook-secret");
  if (!timingSafeCompare(provided, secret)) return respond("Unauthorized", 401);
  if (!hasServiceRoleKey()) return respond("Payout reconciliation is unavailable", 503);

  let body: any;
  try {
    const text = await readBoundedRequestText(req, 64 * 1024);
    if (text === null) return respond("Callback is too large", 413);
    body = JSON.parse(text);
  } catch {
    return respond("Malformed callback", 400);
  }
  const result = body?.Result ?? body;
  const conversationId = typeof result?.ConversationID === "string" &&
      result.ConversationID.length <= 128 ? result.ConversationID : null;
  const originatorId = typeof result?.OriginatorConversationID === "string" &&
      result.OriginatorConversationID.length <= 128 ? result.OriginatorConversationID : null;
  const resultDesc = String(result?.ResultDesc ?? "Queue timeout").slice(0, 300);
  const admin = createAdminClient();

  const explicitId = req.nextUrl.searchParams.get("withdrawalId") ||
    req.nextUrl.searchParams.get("withdrawal_id");
  if (explicitId && !isValidUuid(explicitId)) return respond("Invalid withdrawal ID", 400);
  let withdrawalId: string | null = explicitId;
  if (!withdrawalId && (conversationId || originatorId)) {
    const { data, error } = await admin.rpc("find_withdrawal_by_b2c_ids", {
      p_b2c_conversation_id: conversationId,
      p_b2c_originator_conversation_id: originatorId,
    });
    if (error) return respond("Payout lookup failed", 503);
    withdrawalId = (Array.isArray(data) ? data[0] : data)?.id ?? null;
  }
  if (withdrawalId) {
    const { data, error } = await admin.from("seller_withdrawals")
      .select("id, status, b2c_conversation_id, b2c_originator_conversation_id")
      .eq("id", withdrawalId).maybeSingle();
    if (error) return respond("Payout record unavailable", 503);
    if (!data || !payoutProviderIdsMatch(data, conversationId, originatorId)) {
      await recordPayoutReconciliationEvent(admin, {
        withdrawalId, source: "b2c_queue_timeout", conversationId, originatorId,
        resultDescription: resultDesc, reason: "missing_or_conflicting_provider_ids",
      });
      return respond("Provider identifiers do not match; reconcile payout", 503);
    }
  }

  const saved = await recordPayoutReconciliationEvent(admin, {
    withdrawalId, source: "b2c_queue_timeout", conversationId, originatorId,
    resultDescription: resultDesc,
    reason: withdrawalId ? "queue_timeout_not_proof_of_failure" : "unmatched_queue_timeout",
  });
  if (!saved) return respond("Timeout evidence could not be recorded", 503);
  if (!withdrawalId) return respond("Unmatched timeout; operator reconciliation required", 503);
  console.warn(`[b2c-timeout] withdrawal=${withdrawalId}; reserved balance unchanged, statement review needed.`);
  return respond("Recorded for reconciliation");
}
