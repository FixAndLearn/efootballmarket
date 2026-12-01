import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getClientIp } from "@/lib/security/guards";
import { checkRateLimit, SharedSecurityStateUnavailableError } from "@/lib/security/rateLimiter";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { matchesSupportCaseInput, supportCaseInput } from "@/lib/support/cases";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const CASE_COLUMNS = "id, case_number, order_id, topic, reference, description, status, public_response, created_at, updated_at";

/** Cases are private: no guest submissions and no browser access to the table.
 * Guests can still use WhatsApp/email drafts without us storing their message.
 */
async function getCaller() {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { error: respond({ error: "Sign in to open and track a private support case." }, 401) };
  if (!hasServiceRoleKey()) return { error: respond({ error: "Case tracking is temporarily unavailable. Please use the support desk drafts." }, 503) };

  const client = createAdminClient();
  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("is_suspended")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return { error: respond({ error: "Could not verify your account. Try again later." }, 503) };
  if (!profile || profile.is_suspended) return { error: respond({ error: "This account cannot open cases. Contact the desk directly." }, 403) };
  return { user, client };
}

export async function GET(req: NextRequest) {
  try {
    const caller = await getCaller();
    if ("error" in caller) return caller.error;
    const rawPage = req.nextUrl.searchParams.get("page") || "0";
    if (!/^\d{1,4}$/.test(rawPage) || Number(rawPage) > 1000) {
      return respond({ error: "Invalid support case page." }, 400);
    }
    const page = Number(rawPage);
    const pageSize = 20;
    const { data, count, error } = await caller.client.from("support_cases")
      .select(CASE_COLUMNS, { count: "exact" })
      .eq("user_id", caller.user.id)
      .order("created_at", { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) {
      console.error("Could not list private support cases:", error.code);
      return respond({ error: "Could not load your cases right now." }, 503);
    }
    return respond({ cases: data || [], total: count || 0, page, pageSize });
  } catch {
    return respond({ error: "Case tracking is temporarily unavailable." }, 503);
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await getCaller();
    if ("error" in caller) return caller.error;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return respond({ error: "Send JSON support details." }, 415);
    }
    if (Number(req.headers.get("content-length") || 0) > 12_000) {
      return respond({ error: "Support details are too long." }, 413);
    }
    const body = await readBoundedRequestText(req, 12_000);
    if (body === null) return respond({ error: "Support details are too long." }, 413);
    let json: unknown;
    try { json = JSON.parse(body); } catch { return respond({ error: "Invalid support details." }, 400); }
    const parsed = supportCaseInput.safeParse(json);
    if (!parsed.success) return respond({ error: "Select a topic, write 10–1500 characters, and remove any passwords, PINs or login codes." }, 400);
    const input = parsed.data;
    const { user, client } = caller;

    // Stable request ID makes retries safe after a lost response, without
    // creating a second case or consuming another rate-limit slot.
    const findExisting = () => client.from("support_cases")
      .select(CASE_COLUMNS)
      .eq("user_id", user.id)
      .eq("request_id", input.requestId)
      .maybeSingle();
    const existing = await findExisting();
    if (existing.error) return respond({ error: "Could not check whether this case already exists." }, 503);
    if (existing.data) {
      if (!matchesSupportCaseInput(existing.data, input)) return respond({ error: "This request ID belongs to a different draft. Refresh and submit the new draft." }, 409);
      return respond({ success: true, case: existing.data, alreadySubmitted: true });
    }

    const userLimit = await checkRateLimit(`support:cases:user:${user.id}`, 6, 3_600_000);
    const ipLimit = await checkRateLimit(`support:cases:ip:${getClientIp(req)}`, 30, 3_600_000);
    if (!userLimit.success || !ipLimit.success) {
      return NextResponse.json(
        { error: "Too many new cases. Please use your existing case or contact the desk for urgent help." },
        { status: 429, headers: { ...headers, "Retry-After": String(Math.max(1, Math.max(userLimit.reset, ipLimit.reset) - Math.floor(Date.now() / 1000))) } }
      );
    }

    let orderId: string | null = null;
    let reference = input.reference;
    if (input.orderId) {
      const order = await client.from("orders")
        .select("id, buyer_id, seller_id, order_number")
        .eq("id", input.orderId)
        .maybeSingle();
      if (order.error) return respond({ error: "Could not verify the linked order. Try again." }, 503);
      if (!order.data || (order.data.buyer_id !== user.id && order.data.seller_id !== user.id)) {
        return respond({ error: "This order is not linked to your account." }, 403);
      }
      orderId = order.data.id;
      reference = order.data.order_number;
    }

    const { data, error } = await client.from("support_cases")
      .insert({
        request_id: input.requestId,
        user_id: user.id,
        order_id: orderId,
        topic: input.topic,
        reference,
        description: input.description,
      })
      .select(CASE_COLUMNS)
      .single();
    if (error) {
      if (error.code === "23505") {
        const duplicate = await findExisting();
        if (!duplicate.error && duplicate.data) {
          if (!matchesSupportCaseInput(duplicate.data, input)) return respond({ error: "This request ID belongs to a different draft. Refresh and submit the new draft." }, 409);
          return respond({ success: true, case: duplicate.data, alreadySubmitted: true });
        }
        return respond({ error: "Could not assign a case number. Please retry with a new request ID." }, 409);
      }
      console.error("Could not save private support case:", error.code);
      return respond({ error: "Could not save your case. Your draft remains here; please retry or contact the desk." }, 503);
    }

    return respond({ success: true, case: data }, 201);
  } catch (error) {
    if (error instanceof SharedSecurityStateUnavailableError) {
      return respond({ error: "Case tracking is temporarily unavailable. Please use WhatsApp or email instead." }, 503);
    }
    return respond({ error: "Could not open your case. Keep your draft and try again." }, 503);
  }
}
