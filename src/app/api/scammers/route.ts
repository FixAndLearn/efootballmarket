import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, maskPhoneNumber } from "@/lib/security/guards";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { isSafePublicIncidentSummary, parseFraudLookup, safePublicAlias, safePublicPlatformLabel } from "@/lib/fraud/lookup";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { z } from "zod";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const PUBLIC_COLUMNS = "id, phone_number, username_alias, platform_source, public_summary, amount_scammed_kes, created_at";

/** Only exact, moderator-verified identifiers can generate a public match.
 * A failed query is an outage, NEVER a clean result or a safety guarantee.
 */
export async function GET(req: NextRequest) {
  try {
    const rate = await checkRateLimit(`scammer_lookup:${getClientIp(req)}`, 30, 60_000);
    if (!rate.success) return respond({ error: "Too many lookups. Please wait a minute." }, 429);
    if (req.nextUrl.searchParams.size !== 1) return respond({ error: "Enter one phone number or handle." }, 400);
    const lookup = parseFraudLookup(req.nextUrl.searchParams.get("q"));
    if (!lookup) return respond({ error: "Enter a complete phone number or exact @handle." }, 400);
    if (!hasServiceRoleKey()) return respond({ error: "Lookup is temporarily unavailable. Do not treat this as a clean result." }, 503);

    const client = createAdminClient();
    let query = client.from("scammer_reports")
      .select(PUBLIC_COLUMNS, { count: "exact" })
      .eq("verified_status", "verified");
    if (lookup.kind === "phone") query = query.eq("phone_number", lookup.value);
    else {
      // In a Postgres ILIKE pattern, underscore is a wildcard. Escape it to
      // prevent false accusations from a handle containing underscores.
      const literalHandle = lookup.value.replace(/[\\%_]/g, "\\$&");
      query = query.ilike("username_alias", literalHandle);
    }
    const { data, count, error } = await query.order("created_at", { ascending: false }).limit(10);
    if (error || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 ||
        !Array.isArray(data) || count < data.length || (count > 0 && data.length === 0) ||
        data.some((row) => !isSafePublicIncidentSummary(row.public_summary))) {
      // A legacy or out-of-band edit can leave a verified row with unsafe
      // public text. Never publish it or misreport the lookup as clean.
      console.warn("Fraud lookup unavailable or unsafe:", error?.code);
      return respond({ error: "Lookup is temporarily unavailable. Do not treat this as a clean result." }, 503);
    }

    return respond({ total: count, limited: count > data.length, scammers: data.map((row) => ({
      id: row.id,
      phone_number: row.phone_number ? maskPhoneNumber(row.phone_number) : undefined,
      username_alias: safePublicAlias(row.username_alias) || "Reported handle",
      platform_source: safePublicPlatformLabel(row.platform_source),
      incident_summary: row.public_summary,
      amount_scammed_kes: row.amount_scammed_kes == null ? undefined : Number(row.amount_scammed_kes),
      verified_status: "verified",
      created_at: row.created_at,
    })) });
  } catch {
    return respond({ error: "Lookup is temporarily unavailable. Do not treat this as a clean result." }, 503);
  }
}

const reportSchema = z.object({
  phoneNumber: z.string().trim().max(32).optional().default(""),
  usernameAlias: z.string().trim().max(100).optional().default(""),
  platformSource: z.string().trim().max(80).optional().default("WhatsApp / Off-Platform"),
  incidentSummary: z.string().trim().min(15).max(1200),
  reporterContact: z.string().trim().max(100).optional().default(""),
  amountScammedKes: z.union([z.string().max(30), z.number()]).optional(),
}).strict();

/** Reports stay private until a moderator checks evidence and writes a separate
 * public, contact-free summary. A report alone never labels anyone a scammer.
 */
export async function POST(req: NextRequest) {
  try {
    const rate = await checkRateLimit(`scammer_report:${getClientIp(req)}`, 5, 600_000);
    if (!rate.success) return respond({ error: "Too many incident reports. Please wait ten minutes." }, 429);
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return respond({ error: "Send a JSON incident report." }, 415);
    }
    const text = await readBoundedRequestText(req, 2_500);
    if (text === null) return respond({ error: "Report is too large." }, 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { return respond({ error: "Invalid incident report." }, 400); }
    const parsed = reportSchema.safeParse(input);
    if (!parsed.success) return respond({ error: "Check the report fields and factual summary." }, 400);

    const { phoneNumber, usernameAlias, platformSource, incidentSummary, reporterContact, amountScammedKes } = parsed.data;
    const phone = phoneNumber ? parseFraudLookup(phoneNumber) : null;
    const alias = usernameAlias ? parseFraudLookup(usernameAlias) : null;
    if ((phoneNumber && phone?.kind !== "phone") || (usernameAlias && alias?.kind !== "alias") || (!phone && !alias)) {
      return respond({ error: "Provide a complete phone number or a valid @handle." }, 400);
    }
    const amount = amountScammedKes === undefined || amountScammedKes === ""
      ? null : Number(amountScammedKes);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000)) {
      return respond({ error: "Enter a valid, non-negative amount in KES." }, 400);
    }
    if (!hasServiceRoleKey()) return respond({ error: "Incident reporting is temporarily unavailable. Please contact moderation." }, 503);

    const { data: report, error } = await createAdminClient().from("scammer_reports").insert({
      phone_number: phone?.kind === "phone" ? phone.value : null,
      username_alias: alias?.kind === "alias" ? alias.value : null,
      platform_source: platformSource,
      incident_summary: incidentSummary,
      amount_scammed_kes: amount === null ? null : Math.round(amount),
      reporter_contact: reporterContact || null,
      verified_status: "pending",
    }).select("id").single();
    if (error || !report) {
      console.warn("Private incident report insert failed:", error?.code);
      return respond({ error: "Could not submit the incident report right now. Please retry." }, 503);
    }

    // A third-party email must never include the unreviewed allegation, phone,
    // reporter contact or evidence. Staff can read it inside the private queue.
    dispatchAdminWhatsAppAlert({ eventType: "SCAM_REPORT_SUBMITTED", details: `Report ID: ${report.id}` }).catch(() => {});
    return respond({
      success: true,
      reportId: report.id,
      message: "Report logged privately for review. Send evidence to moderation; an allegation alone is not published.",
    }, 201);
  } catch {
    return respond({ error: "Could not submit the incident report right now. Please retry." }, 503);
  }
}
