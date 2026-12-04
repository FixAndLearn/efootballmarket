"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  Clock,
  Flag,
  Inbox,
  Layers,
  PackageCheck,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import type { AdminActionItem } from "@/app/api/admin/summary/route";

interface SummaryPayload {
  counts: {
    pendingReviews: number;
    publishedListings: number;
    activeListings: number;
    openDisputes: number;
    openSupportCases: number;
    pendingWithdrawals: number;
    pendingWithdrawalsSum: number;
    pendingPayments: number;
    refundPending: number;
    refundReserveSum: number;
    openRecallClaims: number;
    pendingReports: number;
    pendingScammers: number;
    pendingVerifications: number;
    pendingAvailabilityPings: number;
    readyWaPosts: number;
    totalUsers: number;
    suspendedUsers: number;
    activeEscrowOrders: number;
    tournamentsCount: number;
    articlesCount: number;
    pendingOffers: number;
  };
  totalActionNeeded: number;
  actionItems: AdminActionItem[];
  recentAuditLogs: any[];
}

export function AdminActionInbox() {
  const router = useRouter();
  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/summary", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load Action Inbox.");
      if (!data?.counts || !Array.isArray(data.actionItems) || !Array.isArray(data.recentAuditLogs)) {
        throw new Error("Incomplete Action Inbox data. Refresh before triaging.");
      }
      setSummary(data);
    } catch (err: any) {
      setSummary(null);
      setError(err?.message || "Could not load Action Inbox.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    const onRefresh = () => void loadSummary();
    window.addEventListener("efm:admin-refresh", onRefresh);
    return () => window.removeEventListener("efm:admin-refresh", onRefresh);
  }, [loadSummary]);

  const counts = summary?.counts;

  const kpiCards = [
    {
      label: "Squads to Review",
      value: counts?.pendingReviews ?? 0,
      sub: `${counts?.publishedListings ?? 0} live on marketplace`,
      href: "/admin?tab=listings",
      tone: (counts?.pendingReviews ?? 0) > 0 ? "amber" : "neutral",
      icon: Layers,
    },
    {
      label: "Disputes & Recalls",
      value: (counts?.openDisputes ?? 0) + (counts?.openRecallClaims ?? 0),
      sub: `${counts?.openDisputes ?? 0} disputes · ${counts?.openRecallClaims ?? 0} recall claims`,
      href: (counts?.openDisputes ?? 0) > 0 ? "/admin?tab=disputes" : "/admin/recall-claims",
      tone: (counts?.openDisputes ?? 0) + (counts?.openRecallClaims ?? 0) > 0 ? "red" : "neutral",
      icon: ShieldAlert,
    },
    {
      label: "Support Cases",
      value: counts?.openSupportCases ?? 0,
      sub: "Private customer requests awaiting a desk response",
      href: "/admin?tab=support",
      tone: (counts?.openSupportCases ?? 0) > 0 ? "amber" : "neutral",
      icon: Inbox,
    },
    {
      label: "Payouts & Refunds Due",
      value: (counts?.pendingWithdrawals ?? 0) + (counts?.refundPending ?? 0),
      sub: `${formatCurrency(counts?.pendingWithdrawalsSum ?? 0)} payouts · ${counts?.refundPending ?? 0} refunds`,
      href: (counts?.refundPending ?? 0) > 0 ? "/admin?tab=orders" : "/admin?tab=withdrawals",
      tone: (counts?.pendingWithdrawals ?? 0) + (counts?.refundPending ?? 0) > 0 ? "amber" : "neutral",
      icon: Banknote,
    },
    {
      label: "Active Escrow Orders",
      value: counts?.activeEscrowOrders ?? 0,
      sub: `${counts?.pendingPayments ?? 0} awaiting payment`,
      href: "/admin?tab=orders",
      tone: (counts?.activeEscrowOrders ?? 0) > 0 ? "sky" : "neutral",
      icon: PackageCheck,
    },
    {
      label: "Trust & Safety Queue",
      value:
        (counts?.pendingReports ?? 0) +
        (counts?.pendingScammers ?? 0) +
        (counts?.pendingVerifications ?? 0),
      sub: `${counts?.pendingReports ?? 0} reports · ${counts?.pendingScammers ?? 0} scammers · ${counts?.pendingVerifications ?? 0} checks`,
      href: (counts?.pendingReports ?? 0) > 0 ? "/admin?tab=reports" : "/admin?tab=scammers",
      tone:
        (counts?.pendingReports ?? 0) +
          (counts?.pendingScammers ?? 0) +
          (counts?.pendingVerifications ?? 0) >
        0
          ? "amber"
          : "neutral",
      icon: Flag,
    },
    {
      label: "Accounts & Events",
      value: counts?.totalUsers ?? 0,
      sub: `${counts?.suspendedUsers ?? 0} suspended · ${counts?.tournamentsCount ?? 0} tournaments`,
      href: "/admin?tab=users",
      tone: "neutral",
      icon: BadgeCheck,
    },
  ] as const;

  const toneStyle = (tone: string) => {
    if (tone === "red") return "border-sx-red-border bg-sx-red-tint/40";
    if (tone === "amber") return "border-sx-amber-border bg-sx-amber-tint/40";
    if (tone === "sky") return "border-sx-info-border bg-sx-info-tint/40";
    return "border-sx-border bg-sx-card";
  };

  const severityBadge = (sev: AdminActionItem["severity"]) => {
    if (sev === "high") return "bg-sx-red-tint text-sx-red-text border-sx-red-border";
    if (sev === "medium") return "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border";
    return "bg-sx-info-tint text-sx-info-text border-sx-info-border";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-green-text text-xs font-bold uppercase tracking-wider mb-1">
            <Inbox className="w-3.5 h-3.5" />
            <span>Operational Triage Center</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display flex items-center gap-2.5">
            <span>Action Inbox</span>
            {error ? (
              <span className="text-xs px-2.5 py-0.5 rounded-full border font-mono font-bold bg-sx-red-tint text-sx-red-text border-sx-red-border">Queue unavailable</span>
            ) : (
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full border font-mono font-bold ${
                  (summary?.totalActionNeeded ?? 0) > 0
                    ? "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border"
                    : "bg-sx-green-tint text-sx-green-text border-sx-green-border"
                }`}
              >
                {loading && !summary ? "Checking queues…" : `${summary?.totalActionNeeded ?? 0} pending items`}
              </span>
            )}
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Priority tasks across escrow, listings, withdrawals, reports, and trust verification sorted by urgency.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button type="button" variant="secondary" size="sm" onClick={() => void loadSummary()} isLoading={loading}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Inbox</span>
          </Button>
          <Link href="/seller/create-listing">
            <Button type="button" variant="primary" size="sm">
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Direct Post Squad</span>
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">
          {error} Queue counts and audit data are unavailable, not zero. Refresh before triaging.
        </div>
      )}

      {!error && <>
      {/* Command Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => router.push(card.href)}
              className={`text-left p-4 rounded-2xl border transition hover:border-sx-green-border cursor-pointer space-y-1.5 ${toneStyle(
                card.tone
              )}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                  {card.label}
                </span>
                <Icon className="w-4 h-4 text-sx-muted shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">
                {loading && !summary ? "—" : card.value}
              </p>
              <p className="text-[11px] text-sx-muted font-mono truncate">{card.sub}</p>
            </button>
          );
        })}
      </div>

      {summary && <p className="rounded-xl border border-sx-border bg-sx-subtle px-4 py-3 text-xs text-sx-ink-soft">
        Exact financial queues: {counts!.pendingWithdrawals} pending/processing payouts totaling {formatCurrency(counts!.pendingWithdrawalsSum)}; {counts!.refundPending} manual buyer refunds with {formatCurrency(counts!.refundReserveSum)} in held <strong>seller reserve</strong>. The reserve is not necessarily the buyer&apos;s gross refund amount; reconcile provider receipts and platform fees separately.
      </p>}

      {/* Priority Queue + Recent Audit Stream */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-2xl border border-sx-border bg-sx-card overflow-hidden">
          <div className="px-4 py-3.5 border-b border-sx-border flex items-center justify-between bg-sx-subtle">
            <h3 className="text-sm font-bold text-sx-ink flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-sx-amber-text" />
              <span>Needs Attention Now</span>
            </h3>
            <span className="text-[11px] font-mono text-sx-muted">
              {summary?.actionItems?.length ?? 0} top items
            </span>
          </div>

          {loading && !summary ? (
            <div className="p-6 space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-sx-subtle animate-pulse" />
              ))}
            </div>
          ) : (summary?.actionItems?.length ?? 0) === 0 ? (
            <div className="p-10 text-center space-y-2">
              {(summary?.totalActionNeeded ?? 0) > 0 ? (
                <>
                  <AlertTriangle className="w-8 h-8 text-sx-amber-text mx-auto" />
                  <p className="text-sm font-bold text-sx-ink">Pending work outside this preview</p>
                  <p className="text-xs text-sx-muted">
                    {summary!.totalActionNeeded} items are due across the full queues. Use the exact KPI counts above to open each queue; this preview is not a complete ledger.
                  </p>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-8 h-8 text-sx-green-text mx-auto" />
                  <p className="text-sm font-bold text-sx-ink">All queues are clear</p>
                  <p className="text-xs text-sx-muted">No pending work is recorded in the available queues.</p>
                </>
              )}
            </div>
          ) : (
            <div className="divide-y divide-sx-border">
              {summary!.actionItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => router.push(item.href)}
                  className="w-full text-left px-4 py-3.5 hover:bg-sx-subtle transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${severityBadge(
                          item.severity
                        )}`}
                      >
                        {item.severity}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-sx-ink truncate">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-xs text-sx-muted truncate">{item.subtitle}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-sx-green-text shrink-0">
                    <span>Open</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Recent Admin Audit Feed */}
        <div className="rounded-2xl border border-sx-border bg-sx-card overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-sx-border flex items-center justify-between bg-sx-subtle">
            <h3 className="text-sm font-bold text-sx-ink flex items-center gap-2">
              <Clock className="w-4 h-4 text-sx-info-text" />
              <span>Recent Audit Trail</span>
            </h3>
            <button
              type="button"
              onClick={() => router.push("/admin?tab=audit")}
              className="text-[11px] font-bold text-sx-green-text hover:underline"
            >
              View all
            </button>
          </div>

          <div className="divide-y divide-sx-border flex-1">
            {(summary?.recentAuditLogs?.length ?? 0) === 0 ? (
              <div className="p-6 text-center text-xs text-sx-muted">
                No audit log events recorded yet.
              </div>
            ) : (
              summary!.recentAuditLogs.map((log: any) => (
                <div key={log.id} className="px-4 py-3 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-sx-ink truncate">
                      {log.action}
                    </span>
                    <span className="text-[10px] text-sx-muted shrink-0">
                      {new Date(log.created_at).toLocaleDateString("en-KE", {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </div>
                  <p className="text-[11px] text-sx-muted truncate">
                    {log.resource_type} · {String(log.resource_id || "").slice(0, 12)}
                  </p>
                  {log.admin_email && (
                    <p className="text-[10px] font-mono text-sx-muted truncate">{log.admin_email}</p>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="p-3 border-t border-sx-border bg-sx-subtle flex items-center justify-between text-[11px] text-sx-muted">
            <span className="inline-flex items-center gap-1">
              <Smartphone className="w-3.5 h-3.5" />
              <span>Offers pending: {counts?.pendingOffers ?? 0}</span>
            </span>
            <button
              type="button"
              onClick={() => router.push("/admin?tab=settings")}
              className="font-bold text-sx-ink hover:text-sx-green-text"
            >
              System Health →
            </button>
          </div>
        </div>
      </div>
      </>}
    </div>
  );
}
