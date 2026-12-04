"use client";

import React, { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
  RefreshCw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";

export interface AdminWithdrawalsTabProps {
  withdrawals: any[];
  pendingWithdrawalsCount: number;
  b2cConfigured?: boolean;
  onReload?: () => void;
}

export function AdminWithdrawalsTab({
  withdrawals,
  pendingWithdrawalsCount,
  b2cConfigured = false,
  onReload,
}: AdminWithdrawalsTabProps) {
  const [withdrawalFilter, setWithdrawalFilter] = useState<
    "all" | "pending" | "processing" | "completed" | "rejected"
  >("pending");
  const [withdrawalSearch, setWithdrawalSearch] = useState("");
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  const copyPhone = useCallback((phone: string) => {
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 1500);
  }, []);

  const reloadWithdrawals = useCallback(() => {
    onReload?.();
  }, [onReload]);

  const filteredWithdrawals = useMemo(() => {
    return (withdrawals || []).filter((w: any) => {
      if (withdrawalFilter !== "all" && w.status !== withdrawalFilter) {
        return false;
      }
      if (!withdrawalSearch.trim()) return true;
      const q = withdrawalSearch.toLowerCase();
      return (
        String(w.id || "").toLowerCase().includes(q) ||
        String(w.seller?.username || "").toLowerCase().includes(q) ||
        String(w.phone_number || w.seller?.phone_number || "").includes(q) ||
        String(w.b2c_transaction_id || "").toLowerCase().includes(q)
      );
    });
  }, [withdrawals, withdrawalFilter, withdrawalSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-amber-text text-xs font-bold uppercase tracking-wider mb-1">
            <Banknote className="w-3.5 h-3.5" />
            <span>Seller M-Pesa Disbursements</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display flex items-center gap-2.5">
            <span>M-Pesa Payouts</span>
            {pendingWithdrawalsCount > 0 ? (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border font-mono font-bold">
                {pendingWithdrawalsCount} awaiting action
              </span>
            ) : (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-sx-green-tint text-sx-green-text border border-sx-green-border font-mono font-bold">
                All processed
              </span>
            )}
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            {b2cConfigured
              ? "Daraja credentials are configured, but new payouts and wallet restoration are paused during reconciliation."
              : "New payouts and wallet restoration are paused; Daraja B2C credentials are not configured."}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold shrink-0 ${
            b2cConfigured
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
          }`}
        >
          <span>{b2cConfigured ? "B2C Configured · Paused" : "Payouts Paused"}</span>
        </span>
      </div>

      <div role="status" className="flex items-start gap-2 rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 text-xs text-sx-amber-text">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <p>New withdrawal requests, B2C dispatches, manual paid decisions and balance restoration are paused. A timeout, rejected request or missing provider ID does not establish that no transfer occurred. Keep prior reserves held and reconcile the withdrawal ID against the Safaricom statement with finance before taking action.</p>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-sx-subtle border border-sx-border text-xs overflow-x-auto">
          {(["all", "pending", "processing", "completed", "rejected"] as const).map((filter) => {
            const count =
              filter === "all"
                ? withdrawals.length
                : withdrawals.filter((w) => w.status === filter).length;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => setWithdrawalFilter(filter)}
                className={`px-3 py-1.5 rounded-lg font-medium transition capitalize flex items-center gap-1.5 shrink-0 ${
                  withdrawalFilter === filter
                    ? "bg-sx-contrast text-sx-contrast-fg font-bold"
                    : "text-sx-muted hover:text-sx-ink"
                }`}
              >
                <span>{filter}</span>
                <span className="text-[10px] opacity-80 font-mono">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={reloadWithdrawals}
            className="p-2 rounded-xl bg-sx-card border border-sx-border text-sx-muted hover:text-sx-ink transition-colors"
            title="Refresh withdrawals"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-sx-muted" />
            <input
              type="text"
              placeholder="Search phone, seller, receipt..."
              value={withdrawalSearch}
              onChange={(e) => setWithdrawalSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-sx-card border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </div>
        </div>
      </div>

      {filteredWithdrawals.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-sx-card border border-sx-border text-sx-muted space-y-2">
          <Banknote className="w-8 h-8 mx-auto text-sx-muted" />
          <p className="text-xs font-semibold text-sx-ink">No withdrawal requests found</p>
          <p className="text-[11px] text-sx-muted">
            {withdrawalFilter !== "all"
              ? `There are no withdrawals with status "${withdrawalFilter}".`
              : "No sellers have requested withdrawals yet."}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-sx-card border border-sx-border">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-sx-ink-soft">
              <thead className="bg-sx-subtle border-b border-sx-border text-[11px] text-sx-muted uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-4 py-3">Seller</th>
                  <th className="px-4 py-3">M-Pesa Phone</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status &amp; Ref</th>
                  <th className="px-4 py-3">Requested Date</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sx-border">
                {filteredWithdrawals.map((w) => {
                  const isPending = w.status === "pending" || w.status === "processing";
                  const isProcessing = w.status === "processing";
                  const isCompleted = w.status === "completed";
                  const isRejected = w.status === "rejected";

                  return (
                    <tr key={w.id} className="hover:bg-sx-subtle/50 transition-colors">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-sx-ink">
                          @{w.seller?.username || "Unknown Seller"}
                        </div>
                        <div className="text-[10px] text-sx-muted font-mono">
                          {w.seller?.email || w.seller_id}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 font-mono text-sx-ink-soft">
                          <span>{formatDisplayPhone(w.phone_number)}</span>
                          <button
                            type="button"
                            onClick={() => copyPhone(w.phone_number)}
                            className="p-1 rounded hover:bg-sx-subtle text-sx-muted hover:text-sx-ink transition-colors"
                            title="Copy phone number"
                          >
                            {copiedPhone === w.phone_number ? (
                              <Check className="w-3.5 h-3.5 text-sx-green-text" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <a
                            href={`https://wa.me/${formatWhatsAppPhone(w.phone_number)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 rounded hover:bg-sx-green-tint text-sx-green-text transition-colors"
                            title="Chat on WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 font-mono font-bold text-sx-green-text text-sm">
                        {formatCurrency(w.amount)}
                      </td>

                      <td className="px-4 py-3.5 space-y-1">
                        {isPending && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text">
                            <Clock className="w-3 h-3" />
                            {isProcessing ? "Processing B2C" : "Pending Review"}
                          </span>
                        )}
                        {isCompleted && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sx-green-tint border border-sx-green-border text-sx-green-text">
                            <CheckCircle2 className="w-3 h-3" />
                            Paid
                          </span>
                        )}
                        {isRejected && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sx-red-tint border border-sx-red-border text-sx-red-text">
                              <XCircle className="w-3 h-3" />
                              Rejected
                            </span>
                            {w.failure_reason && (
                              <p className="text-[10px] text-sx-muted italic max-w-xs truncate">
                                Reason: {w.failure_reason}
                              </p>
                            )}
                          </div>
                        )}
                        {w.b2c_transaction_id && (
                          <p className="text-[10px] font-mono text-sx-ink-soft">
                            Ref: {w.b2c_transaction_id}
                          </p>
                        )}
                        {!w.b2c_transaction_id && w.b2c_conversation_id && (
                          <p className="text-[10px] font-mono text-sx-muted">
                            Conv: {w.b2c_conversation_id}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-[11px] text-sx-muted">
                        {new Date(w.created_at).toLocaleString("en-KE")}
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        {isPending ? (
                          <span className="text-[11px] text-sx-amber-text font-semibold">
                            Awaiting provider-statement reconciliation; no payout retry or balance restoration
                          </span>
                        ) : (
                          <span className="text-[11px] text-sx-muted italic">Closed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
}
