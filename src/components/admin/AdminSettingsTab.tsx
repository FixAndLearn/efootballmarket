"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Crown,
  Mail,
  RefreshCw,
  Save,
  Settings,
  Trash2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

interface AdminSettingsTabProps {
  onFeedback: (fb: { type: "success" | "error"; message: string } | null) => void;
}

const SETTING_META: Record<
  string,
  { label: string; unit: string; min: number; max: number; helper: string }
> = {
  platform_fee_percent: {
    label: "Marketplace Escrow Fee",
    unit: "%",
    min: 0,
    max: 25,
    helper: "Percentage deducted from completed squad orders.",
  },
  escrow_inspection_hours: {
    label: "Buyer Inspection Window",
    unit: "hours",
    min: 1,
    max: 168,
    helper: "Buyer inspection interval after delivery; payout at expiry is deferred for review.",
  },
  min_withdrawal_amount: {
    label: "Minimum Seller Withdrawal",
    unit: "KES",
    min: 50,
    max: 50000,
    helper: "Smallest M-Pesa payout amount a seller can request.",
  },
};

export function AdminSettingsTab({ onFeedback }: AdminSettingsTabProps) {
  const [settings, setSettings] = useState<any[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [diagBusy, setDiagBusy] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load settings.");
      setSettings(data.settings || []);
      const nextDraft: Record<string, string> = {};
      for (const s of data.settings || []) {
        nextDraft[s.key] = String(s.value ?? "");
      }
      setDraftValues(nextDraft);
      setDiagnostics(data.diagnostics || null);
      setIsSuperAdmin(Boolean(data.isSuperAdmin));
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Failed to load settings." });
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const saveSetting = async (key: string) => {
    const numeric = Number(draftValues[key]);
    if (!Number.isFinite(numeric)) {
      onFeedback({ type: "error", message: "Enter a valid number." });
      return;
    }
    setSavingKey(key);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value: numeric }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save setting.");
      onFeedback({ type: "success", message: data.message });
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      await loadData();
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Could not save setting." });
    } finally {
      setSavingKey(null);
    }
  };

  const runDiagnostic = async (action: "test_alert_email" | "prune_runtime_state") => {
    setDiagBusy(action);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Diagnostic action failed.");
      onFeedback({ type: "success", message: data.message });
      await loadData();
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Diagnostic action failed." });
    } finally {
      setDiagBusy(null);
    }
  };

  const healthFlags = diagnostics
    ? [
        { label: "Supabase Service Role", ok: diagnostics.serviceRoleConfigured },
        { label: "Resend Email API", ok: diagnostics.resendConfigured },
        {
          label: `Admin Alert Email (${diagnostics.adminAlertEmailPreview || "unset"})`,
          ok: diagnostics.adminAlertEmailConfigured,
        },
        {
          label: `Incoming Payments (${String(diagnostics.incomingPaymentProvider || "paywave").toUpperCase()})`,
          ok: Boolean(diagnostics.incomingPaymentConfigured),
        },
        { label: "PayWave API & Email", ok: Boolean(diagnostics.paywaveConfigured) },
        { label: "PayWave Webhook Secret", ok: Boolean(diagnostics.paywaveWebhookSecretConfigured) },
        { label: "UnifiedPay Fallback API", ok: Boolean(diagnostics.unifiedPayConfigured) },
        { label: `Daraja STK (${diagnostics.mpesaEnv})`, ok: Boolean(diagnostics.mpesaStkConfigured) },
        { label: "Daraja B2C Payouts", ok: Boolean(diagnostics.mpesaB2CConfigured) },
        { label: "WhatsApp Cloud API", ok: Boolean(diagnostics.whatsappCloudConfigured) },
        { label: "Cron Secret Configured", ok: Boolean(diagnostics.cronSecretConfigured) },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-green-text text-xs font-bold uppercase tracking-wider mb-1">
            <Settings className="w-3.5 h-3.5" />
            <span>Platform Configuration &amp; Health</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            System Settings &amp; Diagnostics
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Manage live marketplace parameters, verify Daraja/Resend readiness, and inspect housekeeping queues.
          </p>
        </div>

        <Button type="button" variant="secondary" size="sm" onClick={() => void loadData()} isLoading={loading}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Platform Settings */}
      <div className="rounded-2xl border border-sx-border bg-sx-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-sx-ink flex items-center gap-2">
              <Crown className="w-4 h-4 text-sx-amber-text" />
              <span>Live System Settings (`system_settings`)</span>
            </h3>
            <p className="text-xs text-sx-muted">
              {isSuperAdmin
                ? "Super Admin edits take effect immediately and are written to audit_logs."
                : "Read-only for moderators. Only the Primary Super Admin can edit platform economics."}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {settings.map((s) => {
            const meta = SETTING_META[s.key] || {
              label: s.key,
              unit: "",
              min: 0,
              max: 100000,
              helper: s.description || "",
            };
            return (
              <div key={s.key} className="rounded-xl border border-sx-border bg-sx-subtle p-4 space-y-2.5">
                <div>
                  <span className="text-xs font-bold text-sx-ink block">{meta.label}</span>
                  <span className="text-[11px] text-sx-muted block">{meta.helper}</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={meta.min}
                    max={meta.max}
                    disabled={!isSuperAdmin || savingKey === s.key}
                    value={draftValues[s.key] ?? ""}
                    onChange={(e) =>
                      setDraftValues((prev) => ({ ...prev, [s.key]: e.target.value }))
                    }
                    className="w-full rounded-lg border border-sx-border bg-sx-canvas px-3 py-1.5 text-sm font-mono font-bold text-sx-ink focus:outline-none focus:border-sx-green disabled:opacity-60"
                  />
                  {meta.unit && <span className="text-xs font-mono text-sx-muted shrink-0">{meta.unit}</span>}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-sx-muted font-mono">
                    Updated {new Date(s.updated_at).toLocaleDateString("en-KE")}
                  </span>
                  {isSuperAdmin && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      isLoading={savingKey === s.key}
                      onClick={() => void saveSetting(s.key)}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Integration & Runtime Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-sx-border bg-sx-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-sx-ink flex items-center gap-2">
              <Activity className="w-4 h-4 text-sx-green-text" />
              <span>Integration Readiness</span>
            </h3>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={diagBusy === "test_alert_email"}
              onClick={() => void runDiagnostic("test_alert_email")}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Test Alert Email</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {healthFlags.map((flag) => (
              <div
                key={flag.label}
                className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                  flag.ok
                    ? "border-sx-green-border bg-sx-green-tint/40 text-sx-ink"
                    : "border-sx-amber-border bg-sx-amber-tint/40 text-sx-ink"
                }`}
              >
                <span className="font-medium truncate">{flag.label}</span>
                {flag.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-sx-green-text shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-sx-amber-text shrink-0" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Housekeeping & Runtime State */}
        <div className="rounded-2xl border border-sx-border bg-sx-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-sx-ink">Housekeeping &amp; Runtime Tables</h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={diagBusy === "prune_runtime_state"}
              onClick={() => void runDiagnostic("prune_runtime_state")}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Prune Expired State</span>
            </Button>
          </div>

          {diagnostics && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-sx-border bg-sx-subtle p-3">
                <span className="text-[11px] text-sx-muted block">Rate-Limit Buckets</span>
                <span className="text-lg font-black font-mono text-sx-ink">
                  {diagnostics.rateLimitRows}
                </span>
              </div>
              <div className="rounded-xl border border-sx-border bg-sx-subtle p-3">
                <span className="text-[11px] text-sx-muted block">Idempotency Keys</span>
                <span className="text-lg font-black font-mono text-sx-ink">
                  {diagnostics.idempotencyRows}
                </span>
              </div>
              <div className="rounded-xl border border-sx-border bg-sx-subtle p-3">
                <span className="text-[11px] text-sx-muted block">Stale Offers (&gt;48h)</span>
                <span className="text-lg font-black font-mono text-sx-amber-text">
                  {diagnostics.stalePendingOffers}
                </span>
              </div>
              <div className="rounded-xl border border-sx-border bg-sx-subtle p-3">
                <span className="text-[11px] text-sx-muted block">Stale Unpaid Orders (&gt;24h)</span>
                <span className="text-lg font-black font-mono text-sx-amber-text">
                  {diagnostics.stalePendingOrders}
                </span>
              </div>
            </div>
          )}
          <p className="text-[11px] text-sx-muted">
            Daily Vercel Cron (`/api/cron/housekeeping` at 02:00 UTC) expires pending offers and reports overdue inspections, unpaid orders, and recall holds for reconciliation. It does not automatically release funds, cancel orders, or relist squads.
          </p>
        </div>
      </div>
    </div>
  );
}
