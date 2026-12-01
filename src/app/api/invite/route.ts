import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { sendUserInvitationEmail } from "@/lib/notifications/emailAlert";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const inviteSchema = z.object({
  toEmail: z.email().trim().max(120),
  personalMessage: z.string().trim().max(240).optional(),
}).strict();

async function getInviter() {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { error: respond({ error: "Please sign in to send invitations." }, 401) };
  if (!hasServiceRoleKey()) return { error: respond({ error: "Invitations are temporarily unavailable." }, 503) };
  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("id, username, first_name, last_name, is_suspended")
    .eq("id", user.id).maybeSingle();
  if (profileError) throw profileError;
  if (!profile || profile.is_suspended) return { error: respond({ error: "This account cannot send invitations." }, 403) };
  return { user, profile, admin };
}

export async function GET() {
  try {
    const ctx = await getInviter();
    if ("error" in ctx) return ctx.error;
    const [sent, joined] = await Promise.all([
      ctx.admin.from("user_invitations").select("id", { count: "exact", head: true })
        .eq("inviter_id", ctx.user.id).eq("status", "sent")
        .not("provider_accepted_at", "is", null),
      ctx.admin.from("user_invitations").select("id", { count: "exact", head: true })
        .eq("inviter_id", ctx.user.id).eq("status", "joined"),
    ]);
    if (sent.error || joined.error || sent.count === null || joined.count === null) throw sent.error || joined.error || new Error("Missing invite counts");
    return respond({ username: ctx.profile.username, sent: sent.count, joined: joined.count });
  } catch {
    return respond({ error: "Could not load invitation progress." }, 503);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getInviter();
    if ("error" in ctx) return ctx.error;
    const rate = await checkRateLimit(`invite_email:${ctx.user.id}:${getClientIp(request)}`, 5, 600_000);
    if (!rate.success) return respond({ error: "Invitation limit reached. Please wait a few minutes." }, 429);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON invitation details." }, 415);
    const text = await readBoundedRequestText(request, 700);
    if (text === null) return respond({ error: "Invitation is too large." }, 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { return respond({ error: "Invalid invitation details." }, 400); }
    const parsed = inviteSchema.safeParse(input);
    if (!parsed.success) return respond({ error: "Provide a valid email and an optional short note." }, 400);
    const email = parsed.data.toEmail.toLowerCase();
    if (email === ctx.user.email?.trim().toLowerCase()) return respond({ error: "You cannot invite your own address." }, 400);
    const inviterName = ctx.profile.first_name
      ? `${ctx.profile.first_name} ${ctx.profile.last_name || ""}`.trim()
      : ctx.profile.username;
    const canonicalUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke").replace(/\/+$/, "");
    const shareUrl = `${canonicalUrl}/invite?ref=${encodeURIComponent(ctx.profile.username)}`;
    const code = `inv_${randomUUID().replaceAll("-", "")}`;
    const inviteUrl = `${canonicalUrl}/invite?ref=${code}`;

    // Record before dispatch: an email must never carry an unresolvable link.
    // If the provider fails, mark the record failed and return the share URL.
    const { data: invitation, error: insertError } = await ctx.admin.from("user_invitations")
      .insert({ inviter_id: ctx.user.id, invitee_email: email, code, status: "sent" })
      .select("id").single();
    if (insertError || !invitation) throw insertError || new Error("Could not record invitation");
    let result: Awaited<ReturnType<typeof sendUserInvitationEmail>>;
    try {
      result = await sendUserInvitationEmail({
        toEmail: email, inviterName, inviteCode: code, inviteUrl,
        personalMessage: parsed.data.personalMessage || undefined,
      });
    } catch {
      result = { success: false, error: "Email delivery failed." };
    }
    if (!result.success) {
      const { error: statusError } = await ctx.admin.from("user_invitations")
        .update({ status: "delivery_failed" }).eq("id", invitation.id).eq("status", "sent");
      if (statusError) console.warn("Invite delivery status could not be updated:", statusError.code);
      // Even if the failure update fails, the null confirmation timestamp
      // keeps this row out of the sent-email total.
      return respond({ success: false, delivery: "unavailable", inviteUrl: shareUrl,
        message: "Email delivery could not be confirmed. Share your personal link directly instead." }, 503);
    }
    // A success flag without a provider message ID is not a verifiable send
    // receipt. The provider may still have dispatched it: keep the link live,
    // exclude it from counts, and warn against blind retries.
    if (!result.id?.trim()) {
      return respond({ success: false, delivery: "unconfirmed", inviteUrl: shareUrl,
        message: "The email provider response had no message receipt. Check with your friend before retrying; sharing your link directly is safe." }, 503);
    }
    const { data: confirmed, error: confirmError } = await ctx.admin.from("user_invitations")
      .update({ provider_accepted_at: new Date().toISOString(), provider_message_id: result.id })
      .eq("id", invitation.id).eq("status", "sent").select("id").maybeSingle();
    if (confirmError || !confirmed) {
      console.warn("Invite send receipt could not be recorded:", confirmError?.code);
      return respond({ success: false, delivery: "unconfirmed", inviteUrl: shareUrl,
        message: "The email provider accepted this invitation, but we could not record its delivery status. Check with your friend before retrying; sharing your link directly is safe." }, 503);
    }
    return respond({ success: true, delivery: "email", inviteUrl,
      message: "Invitation dispatched. Joining is counted only after a new account verifies its email." });
  } catch (err: any) {
    console.warn("Invitation send unavailable:", err?.code);
    return respond({ error: "Could not send or record this invitation. Please try again." }, 503);
  }
}
