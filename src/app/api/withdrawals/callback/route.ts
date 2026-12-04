import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { isValidUuid, timingSafeCompare } from "@/lib/security/guards";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import {
  payoutProviderIdsMatch,
  recordPayoutReconciliationEvent,
} from "@/lib/withdrawals/payoutReconciliation";

/** A B2C result is NOT a safe failure/refund signal. Only an authenticated,
 * correlated success with a provider transaction ID may complete a previously
 * processing payout. All other results need statement-backed reconciliation. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function reject(message: string, status: number) {
  console.warn(`[b2c-callback] rejected (${status}): ${message}`);
  return NextResponse.json({ ResultCode: 1, ResultDesc: message }, { status });
}

function callbackId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value.length > 0 && value.length <= 128 ? value : null;
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") || "unknown";
  try {
    const rate = await checkRateLimit(`b2c_callback:${ip}`, 120, 60_000);
    if (!rate.success) return reject("Too many callbacks", 429);
  } catch {
    // Rate limiter failure must not discard a provider outcome.
  }

  const configuredSecret = process.env.MPESA_WEBHOOK_SECRET?.trim();
  if (!configuredSecret) return reject("Callback authentication is not configured", 503);
  const providedSecret = req.nextUrl.searchParams.get("secret") ||
    req.nextUrl.searchParams.get("token") || req.headers.get("x-webhook-secret");
  if (!timingSafeCompare(providedSecret, configuredSecret)) return reject("Unauthorized webhook secret", 401);
  if (!hasServiceRoleKey()) return reject("Server is not configured to settle payouts", 503);

  let body: any;
  try {
    const text = await readBoundedRequestText(req, 64 * 1024);
    if (text === null) return reject("Callback is too large", 413);
    body = JSON.parse(text);
  } catch {
    return reject("Malformed callback body", 400);
  }
  const result = body?.Result ?? body;
  const codeRaw = result?.ResultCode;
  const resultCode = (typeof codeRaw === "number" ||
      typeof codeRaw === "string" && /^-?\d{1,5}$/.test(codeRaw.trim())) &&
      Number.isSafeInteger(Number(codeRaw))
    ? Number(codeRaw) : null;
  const resultDesc = String(result?.ResultDesc ?? "").slice(0, 300);
  const conversationId = callbackId(result?.ConversationID);
  const originatorId = callbackId(result?.OriginatorConversationID);
  const params: unknown = result?.ResultParameters?.ResultParameter;
  const parameterRows = Array.isArray(params) ? params : [];
  const receiptRaw = parameterRows.find((row: any) =>
    row?.Key === "TransactionReceipt" || row?.Key === "TransactionID"
  )?.Value;
  const receipt = callbackId(receiptRaw);
  const validReceipt = receipt && /^[A-Za-z0-9_-]{4,80}$/.test(receipt) ? receipt : null;

  const admin = createAdminClient();
  const explicitId = req.nextUrl.searchParams.get("withdrawalId") ||
    req.nextUrl.searchParams.get("withdrawal_id");
  if (explicitId && !isValidUuid(explicitId)) return reject("Invalid withdrawal ID", 400);

  let withdrawalId: string | null = explicitId;
  if (!withdrawalId && (conversationId || originatorId)) {
    const { data, error } = await admin.rpc("find_withdrawal_by_b2c_ids", {
      p_b2c_conversation_id: conversationId,
      p_b2c_originator_conversation_id: originatorId,
    });
    if (error) return reject("Payout lookup failed", 503);
    const matched = Array.isArray(data) ? data[0] : data;
    withdrawalId = matched?.id || null;
  }
  const details = {
    withdrawalId,
    source: "b2c_result" as const,
    resultCode, resultDescription: resultDesc,
    conversationId, originatorId, transactionId: receipt,
  };
  if (!withdrawalId) {
    console.error("[b2c-callback] ORPHAN payout result; no withdrawal matched provider IDs.");
    await recordPayoutReconciliationEvent(admin, { ...details, reason: "unmatched_provider_result" });
    return reject("Unmatched payout; operator reconciliation required", 503);
  }

  // The signed callback URL contains withdrawalId for results that beat the
  // ConversationID attachment. Once either provider ID has been stored, both
  // must match. Never let one matching ID hide a conflicting second ID.
  const { data: withdrawal, error: readError } = await admin.from("seller_withdrawals")
    .select("id, status, b2c_conversation_id, b2c_originator_conversation_id, b2c_transaction_id")
    .eq("id", withdrawalId).maybeSingle();
  if (readError) return reject("Payout record unavailable", 503);
  if (!withdrawal || !payoutProviderIdsMatch(withdrawal, conversationId, originatorId)) {
    await recordPayoutReconciliationEvent(admin, { ...details, reason: "missing_or_conflicting_provider_ids" });
    return reject("Provider identifiers do not match; reconcile payout", 503);
  }

  if (resultCode !== 0 || !validReceipt) {
    // A queue failure, nonzero result, missing receipt or malformed success
    // must NOT call finalize_b2c_payout('failed'): that legacy RPC credits the
    // seller wallet back. A second payout could then be requested even if the
    // first transfer eventually lands. Record evidence, leave processing.
    const saved = await recordPayoutReconciliationEvent(admin, {
      ...details, reason: resultCode === 0 ? "success_without_valid_transaction_id" : "unverified_provider_failure",
    });
    if (!saved) return reject("Payout evidence could not be recorded", 503);
    console.warn(`[b2c-callback] result for ${withdrawalId} needs statement reconciliation; reserve unchanged.`);
    return NextResponse.json({ ResultCode: 0, ResultDesc: "Recorded for reconciliation" });
  }

  if (withdrawal.status === "completed" && withdrawal.b2c_transaction_id === validReceipt) {
    return NextResponse.json({ ResultCode: 0, ResultDesc: "Already recorded" });
  }
  if (withdrawal.status !== "processing") {
    await recordPayoutReconciliationEvent(admin, { ...details, reason: "success_on_nonprocessing_or_conflicting_payout" });
    return reject("Provider success conflicts with payout state; reconcile", 503);
  }

  const { data: settled, error: settleError } = await admin.rpc("finalize_b2c_payout", {
    p_withdrawal_id: withdrawalId,
    p_outcome: "success",
    p_b2c_conversation_id: conversationId,
    p_b2c_originator_conversation_id: originatorId,
    p_b2c_transaction_id: validReceipt,
    p_failure_reason: null,
  });
  if (settleError) {
    console.error("[b2c-callback] verified payout could not be recorded:", settleError.code);
    return reject("Payout settlement failed", 503);
  }
  const record = settled as {
    id?: string; seller_id?: string; amount?: number | string;
    status?: string; changed?: boolean;
  } | null;
  if (!record || record.id !== withdrawalId || record.status !== "completed") {
    await recordPayoutReconciliationEvent(admin, { ...details, reason: "provider_success_conflicts_with_ledger" });
    return reject("Provider success conflicts with payout ledger; reconcile", 503);
  }
  if (record.changed && record.seller_id) {
    const { error: notifyError } = await admin.from("notifications").insert({
      recipient_id: record.seller_id, type: "order_update",
      title: "M-Pesa Payout Confirmed",
      message: `KES ${Number(record.amount || 0).toLocaleString()} was recorded as sent to M-Pesa (provider transaction ${validReceipt}). Check your M-Pesa SMS or statement.`,
      action_url: "/seller/earnings", is_read: false,
    });
    if (notifyError) console.warn("[b2c-callback] seller notification not recorded.");
  }
  return NextResponse.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
