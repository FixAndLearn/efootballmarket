import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { EscrowService } from "@/services/escrowService";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { isSafeEvidenceUrl } from "@/lib/security/externalEvidence";
import { sendAdminAlertEmail } from "@/lib/notifications/emailAlert";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const claimSchema = z.object({
  description: z.string().trim().min(20).max(4000),
  konamiNoticeReference: z.string().trim().max(200).optional(),
  evidenceUrls: z.array(z.string().trim().max(500).refine(isSafeEvidenceUrl, "Use a public HTTPS evidence link without credentials, IP address or localhost.")).max(5).default([]),
}).strict();

/** Filing freezes only the held remainder. The escrow RPC locks the order and
 * ledger and writes the claim, seller notice and audit entry atomically.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const orderId = (await params).id;
    if (!UUID_RE.test(orderId)) return respond({ error: "Invalid order ID." }, 400);
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return respond({ error: "Sign in to file a recovery claim." }, 401);
    const rate = await checkRateLimit(`recall-claim:${user.id}:${getClientIp(req)}`, 5, 60 * 60 * 1000);
    if (!rate.success) return respond({ error: "Too many claims. Contact support if this is urgent." }, 429);
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON claim details." }, 415);
    const text = await readBoundedRequestText(req, 7_500);
    if (text === null) return respond({ error: "Claim details are too long." }, 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { return respond({ error: "Invalid claim details." }, 400); }
    const parsed = claimSchema.safeParse(input);
    if (!parsed.success) return respond({ error: parsed.error.issues[0]?.message || "Check your claim details." }, 400);
    if (!hasServiceRoleKey()) return respond({ error: "Secure claim filing is unavailable. No money was moved; contact support." }, 503);
    const client = createAdminClient();
    const { data: order, error: lookupError } = await client.from("orders")
      .select("id, order_number, buyer_id, status, total_amount").eq("id", orderId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!order) return respond({ error: "Order not found." }, 404);
    if (order.buyer_id !== user.id) return respond({ error: "Only the order buyer can file a recovery claim." }, 403);
    if (order.status !== "recall_window") return respond({ error: "A claim can be filed only during the active recovery window. Contact support if you need help." }, 409);

    let claimId: string;
    try {
      claimId = await new EscrowService(client as any).openRecallClaim({
        orderId, claimantId: user.id, description: parsed.data.description,
        evidenceUrls: parsed.data.evidenceUrls,
        konamiNoticeReference: parsed.data.konamiNoticeReference || undefined,
      });
    } catch (error: any) {
      if (/active recovery window|positive held reserve|active recall window|window has closed|duplicate key/i.test(error?.message || "")) {
        return respond({ error: "There is no active recovery window with held funds, or another claim is already open. Contact support for a manual review; no refund was confirmed." }, 409);
      }
      throw error;
    }

    // Keep unreviewed allegations and external URLs out of third-party email.
    // Staff must open the private claim queue to inspect evidence.
    const adminEmail = process.env.ADMIN_EMAIL || "brianokibo@gmail.com";
    sendAdminAlertEmail({
      toEmail: adminEmail, subject: `[ACTION] Account-recovery claim on ${order.order_number}`,
      severity: "action",
      body: `Account-recovery claim ${claimId} is awaiting private review. Order ${order.order_number}; held funds are frozen. Open https://www.efootballmarket.co.ke/admin/recall-claims before a payout decision.`,
    }).catch(() => console.warn("Recall claim admin alert unavailable"));

    return respond({ success: true, claimId,
      message: "Claim received. The held portion is frozen while staff review the evidence. Keep Konami correspondence and follow up in the order chat." });
  } catch (err: any) {
    console.warn("Recall claim unavailable:", err?.code);
    return respond({ error: "Could not file this recovery claim. No new claim was confirmed; check the order and contact support." }, 503);
  }
}
