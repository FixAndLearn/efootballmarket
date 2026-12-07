import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isMpesaB2CConfigured, requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { hasServiceRoleKey } from "@/lib/supabase/admin";
import { dispatchAdminAlert } from "@/lib/notifications/adminAlert";
import { sendTransactionalEmail } from "@/lib/resend";
import { invalidatePlatformSettingsCache } from "@/lib/settings/platformSettings";
import { mpesaClient } from "@/lib/mpesa/client";

export const dynamic = "force-dynamic";

const ALLOWED_SETTING_KEYS = new Set([
  "platform_fee_percent",
  "escrow_inspection_hours",
  "min_withdrawal_amount",
]);

export async function GET() {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { admin, isSuperAdmin } = ctx;

    const [settingsRes, rateLimitCountRes, idemCountRes, expiredOffersRes, staleOrdersRes] =
      await Promise.all([
        admin.from("system_settings").select("*").order("key", { ascending: true }),
        admin.from("api_rate_limit_buckets").select("key_hash", { count: "exact", head: true }),
        admin.from("api_idempotency_records").select("key_hash", { count: "exact", head: true }),
        admin
          .from("listing_offers")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending")
          .lt("created_at", new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()),
        admin
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("status", "payment_pending")
          .lt("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
      ]);

    const diagnostics = {
      serviceRoleConfigured: hasServiceRoleKey(),
      resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
      adminAlertEmailConfigured: Boolean(process.env.ADMIN_EMAIL?.trim()),
      adminAlertEmailPreview: process.env.ADMIN_EMAIL?.trim()
        ? process.env.ADMIN_EMAIL.trim().replace(/^(.{2}).+(@.+)$/, "$1***$2")
        : null,
      cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
      incomingPaymentProvider: mpesaClient.getIncomingPaymentProvider(),
      incomingPaymentConfigured: mpesaClient.isIncomingProviderConfigured(),
      paywaveConfigured: mpesaClient.isPaywave(),
      paywaveWebhookSecretConfigured: Boolean(process.env.PAYWAVE_WEBHOOK_SECRET?.trim()),
      unifiedPayConfigured: mpesaClient.isUnifiedPay(),
      mpesaStkConfigured: Boolean(
        process.env.MPESA_CONSUMER_KEY?.trim() &&
          process.env.MPESA_CONSUMER_SECRET?.trim() &&
          process.env.MPESA_SHORTCODE?.trim() &&
          process.env.MPESA_PASSKEY?.trim()
      ),
      mpesaB2CConfigured: isMpesaB2CConfigured(),
      mpesaWebhookSecretConfigured: Boolean(process.env.MPESA_WEBHOOK_SECRET?.trim()),
      mpesaEnv: process.env.MPESA_ENV || "sandbox",
      whatsappCloudConfigured: Boolean(
        process.env.WHATSAPP_CLOUD_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
      ),
      rateLimitRows: rateLimitCountRes.count || 0,
      idempotencyRows: idemCountRes.count || 0,
      stalePendingOffers: expiredOffersRes.count || 0,
      stalePendingOrders: staleOrdersRes.count || 0,
    };

    return NextResponse.json(
      {
        settings: settingsRes.data || [],
        diagnostics,
        isSuperAdmin,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("GET /api/admin/settings error:", err?.message);
    return NextResponse.json({ error: "Could not load system settings & diagnostics." }, { status: 500 });
  }
}

const patchSettingSchema = z.object({
  key: z.string().min(1).max(64),
  value: z.number().min(0).max(100000),
  description: z.string().trim().max(300).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { user, admin, isSuperAdmin } = ctx;

    if (!isSuperAdmin) {
      return NextResponse.json(
        { error: "Only the Primary Super Admin can modify platform settings." },
        { status: 403 }
      );
    }

    const json = await req.json().catch(() => null);
    const parsed = patchSettingSchema.safeParse(json);
    if (!parsed.success || !ALLOWED_SETTING_KEYS.has(parsed.data.key)) {
      return NextResponse.json(
        { error: "Invalid setting key or value." },
        { status: 400 }
      );
    }

    const { key, value, description } = parsed.data;
    if (key === "platform_fee_percent" && (value < 0 || value > 25)) {
      return NextResponse.json({ error: "Platform fee percent must be between 0% and 25%." }, { status: 400 });
    }
    if (key === "escrow_inspection_hours" && (value < 1 || value > 168)) {
      return NextResponse.json({ error: "Inspection hours must be between 1 and 168 hours." }, { status: 400 });
    }
    if (key === "min_withdrawal_amount" && (value < 50 || value > 50000)) {
      return NextResponse.json({ error: "Minimum withdrawal must be between KES 50 and KES 50,000." }, { status: 400 });
    }

    const updateFields: Record<string, any> = {
      value,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    };
    if (description !== undefined) updateFields.description = description;

    const { data: updated, error } = await admin
      .from("system_settings")
      .update(updateFields)
      .eq("key", key)
      .select("*")
      .maybeSingle();

    if (error || !updated) {
      return NextResponse.json({ error: "Could not save platform setting." }, { status: 500 });
    }

    invalidatePlatformSettingsCache();

    await writeAdminAuditLog(admin, {
      actorId: user.id,
      actorEmail: user.email,
      action: "SYSTEM_SETTING_UPDATED",
      resourceType: "system_settings",
      resourceId: key,
      changes: { key, value },
      req,
    });

    return NextResponse.json({
      success: true,
      setting: updated,
      message: `Updated ${key} to ${value}.`,
    });
  } catch (err: any) {
    console.error("PATCH /api/admin/settings error:", err?.message);
    return NextResponse.json({ error: "Could not save system setting." }, { status: 500 });
  }
}

const diagnosticActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("test_alert_email") }),
  z.object({ action: z.literal("prune_runtime_state") }),
]);

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { user, admin } = ctx;

    const json = await req.json().catch(() => null);
    const parsed = diagnosticActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid diagnostic action" }, { status: 400 });
    }

    if (parsed.data.action === "test_alert_email") {
      const adminEmail = (process.env.ADMIN_EMAIL || user.email || "").trim();
      const probe = await sendTransactionalEmail({
        to: adminEmail,
        subject: "eFootballMarket Admin Diagnostic Alert Probe",
        html: `<p>Diagnostic email probe triggered by ${user.email} at ${new Date().toISOString()}.</p>`,
        text: `Diagnostic email probe triggered by ${user.email} at ${new Date().toISOString()}.`,
      });

      await dispatchAdminAlert({
        eventType: "PAYMENT_SUBMITTED",
        orderNumber: "DIAG-TEST",
        listingTitle: "Admin Console Diagnostic Alert (ignore)",
        amount: 1,
        details: `Triggered manually from System Health by ${user.email}`,
      });

      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "ADMIN_ALERT_SELF_TEST",
        resourceType: "system_diagnostics",
        resourceId: "alert_email",
        changes: { probe },
        req,
      });

      return NextResponse.json({
        success: true,
        probe,
        message: probe?.success
          ? `Diagnostic email delivered to ${adminEmail}.`
          : `Probe ran with warning: ${(probe as any)?.error || "check Resend config"}`,
      });
    }

    if (parsed.data.action === "prune_runtime_state") {
      const { data: pruneData, error: pruneErr } = await admin.rpc("prune_runtime_state");
      if (pruneErr) {
        return NextResponse.json({ error: pruneErr.message }, { status: 500 });
      }

      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "RUNTIME_STATE_PRUNED",
        resourceType: "system_diagnostics",
        resourceId: "prune_runtime_state",
        changes: { result: pruneData || null },
        req,
      });

      return NextResponse.json({
        success: true,
        result: pruneData,
        message: "Pruned expired rate-limit buckets and idempotency records.",
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    console.error("POST /api/admin/settings error:", err?.message);
    return NextResponse.json({ error: err?.message || "Diagnostic failed" }, { status: 500 });
  }
}
