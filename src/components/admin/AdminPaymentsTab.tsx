"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Receipt,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatWhatsAppPhone } from "@/lib/utils/phone";
import { UnlinkedCallbackInbox } from "@/components/admin/UnlinkedCallbackInbox";
import { ListingPaymentHistoryReview } from "@/components/admin/ListingPaymentHistoryReview";

interface AdminPaymentsTabProps {
  onFeedback: (fb: { type: "success" | "error"; message: string } | null) => void;
}

type PaymentsSubView = "pending" | "history" | "receipts";

export function AdminPaymentsTab({ onFeedback }: AdminPaymentsTabProps) {
  const [subView, setSubView] = useState<PaymentsSubView>("pending");
  const [pendingOrders, setPendingOrders] = useState<any[]>([]);
  const [recentPayments, setRecentPayments] = useState<any[]>([]);
  const [settlementReceipts, setSettlementReceipts] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [unlinkedPayments, setUnlinkedPayments] = useState<any[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [stmtRef, setStmtRef] = useState("");
  const [stmtNote, setStmtNote] = useState("");
  const [busy, setBusy] = useState(false);

  const loadQueue = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/payments", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.pendingOrders) || !Array.isArray(data.unlinkedPayments) || !data.summary) {
        throw new Error("Incomplete payment review response");
      }
      setPendingOrders(data.pendingOrders);
      setUnlinkedPayments(data.unlinkedPayments);
      setRecentPayments(data.recentPayments || []);
      setSettlementReceipts(data.settlementReceipts || []);
      setSummary(data.summary);
      setLoadError(null);
    } catch {
      setPendingOrders([]);
      setUnlinkedPayments([]);
      setRecentPayments([]);
      setSettlementReceipts([]);
      setSummary(null);
      setLoadError("Payment review data could not be loaded. Do not treat the queue as clear.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const submitReject = async () => {
    if (!rejectTarget) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reject_manual_payment",
          orderId: rejectTarget.id,
          statementReference: stmtRef.trim(),
          statementOutcome: "no_transfer",
          evidenceNote: stmtNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Receipt claim rejection failed");
      onFeedback({ type: "success", message: data.message || "Receipt claim rejected." });
      setRejectTarget(null);
      setStmtRef("");
      setStmtNote("");
      await loadQueue();
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Receipt claim rejection failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-green-text text-xs font-bold uppercase tracking-wider mb-1">
            <Smartphone className="w-3.5 h-3.5" />
            <span>Safaricom Buy Goods Till 1572931 &amp; Daraja STK</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            Payments &amp; Settlement Receipts
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Inspect pending attempts, claims and recent receipts. {summary ? `The displayed receipt total (${formatCurrency(summary.totalSettledKes)}) covers only the loaded receipts.` : "Receipt totals are unavailable until the queue loads."}
          </p>
        </div>

        <Button type="button" variant="secondary" size="sm" onClick={() => void loadQueue()} isLoading={loading}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </Button>
      </div>

      {loadError && <p role="alert" className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 text-sm font-bold text-sx-amber-text">{loadError}</p>}
      {summary && Object.values(summary.truncated || {}).some(Boolean) && (
        <p role="alert" className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 text-sm text-sx-amber-text">
          Results are capped and incomplete. Review the full database and provider evidence before making any reconciliation decision.
          Pending orders: {summary.pendingOrdersCount}; pending attempts: {summary.pendingAttemptsCount}; receipts: {summary.settlementReceiptsCount}.
        </p>
      )}
      <p className="text-xs text-sx-muted">This queue is not a complete listing-history review. A missing payment row or an empty queue does not prove no transfer occurred.</p>

      <ListingPaymentHistoryReview />
      <UnlinkedCallbackInbox />

      {/* Sub-view switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubView("pending")}
          className={`px-3.5 py-2 rounded-full border text-xs font-bold transition ${
            subView === "pending"
              ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
              : "bg-sx-card border-sx-border text-sx-muted hover:text-sx-ink"
          }`}
        >
          Pending Claims &amp; Unpaid ({pendingOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView("history")}
          className={`px-3.5 py-2 rounded-full border text-xs font-bold transition ${
            subView === "history"
              ? "bg-sx-info-tint border-sx-info-border text-sx-info-text"
              : "bg-sx-card border-sx-border text-sx-muted hover:text-sx-ink"
          }`}
        >
          Payment Attempts Ledger ({recentPayments.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView("receipts")}
          className={`px-3.5 py-2 rounded-full border text-xs font-bold transition ${
            subView === "receipts"
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-card border-sx-border text-sx-muted hover:text-sx-ink"
          }`}
        >
          Verified M-Pesa Receipts ({settlementReceipts.length})
        </button>
      </div>

      {subView === "pending" && (
        <div className="rounded-2xl bg-sx-card border border-sx-border overflow-hidden">
          {unlinkedPayments.length > 0 && (
            <div className="p-4 border-b border-sx-amber-border text-sm text-sx-amber-text">
              <p className="font-bold">Pending attempts without a linked order: {unlinkedPayments.length}</p>
              {unlinkedPayments.map((payment) => <p key={payment.id} className="font-mono text-xs break-all">{payment.id} · {formatCurrency(payment.amount, payment.currency || "KES")} · {payment.status} · {payment.checkout_request_id || payment.merchant_request_id || "No provider ID"}</p>)}
            </div>
          )}
          {loading || loadError ? (
            <div className="p-10 text-center text-xs text-sx-muted">{loading ? "Loading payment review…" : "Payment review unavailable."}</div>
          ) : pendingOrders.length === 0 ? (
            <div className="p-10 text-center text-xs text-sx-muted space-y-1">
              <CheckCircle2 className="w-7 h-7 text-sx-green-text mx-auto" />
              <p className="font-bold text-sx-ink">No pending orders or linked pending attempts in the loaded results</p>
            </div>
          ) : (
            <div className="divide-y divide-sx-border">
              {pendingOrders.map((order) => (
                <div
                  key={order.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-sx-subtle/50 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-sx-ink">
                        #{order.order_number}
                      </span>
                      <span className="font-mono text-sm font-extrabold text-sx-green-text">
                        {formatCurrency(order.total_amount, order.currency)}
                      </span>
                      {order.submittedReceipt ? (
                        <span className="px-2 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-[11px] font-bold font-mono">
                          Claimed Receipt: {order.submittedReceipt}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-sx-stone border border-sx-border text-sx-muted text-[11px] font-medium">
                          No claim shown
                        </span>
                      )}
                      <Link
                        href={`/orders/${order.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-sx-green-text hover:underline inline-flex items-center gap-1"
                      >
                        <span>Order Room</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>

                    <p className="text-xs text-sx-amber-text">Order status: {order.status} · Loaded pending attempts: {order.pendingAttemptCount}</p>
                    {order.pendingAttempts.map((attempt: any) => (
                      <p key={attempt.id} className="text-xs text-sx-muted font-mono break-all">
                        {attempt.id} · {attempt.status} · {formatCurrency(attempt.amount, attempt.currency || "KES")} · Checkout: {attempt.checkout_request_id || "—"} · Merchant: {attempt.merchant_request_id || "—"}
                      </p>
                    ))}
                    <p className="text-sm font-bold text-sx-ink line-clamp-1">
                      {order.listing?.title || "Squad Order"}
                    </p>
                    {order.listing?.id && <p className="text-xs text-sx-muted font-mono break-all">Listing ID: {order.listing.id}</p>}
                    <p className="text-xs text-sx-muted">
                      Buyer: <strong>@{order.buyer?.username || "Buyer"}</strong> (
                      {order.buyer?.phone_number || "N/A"}) · Seller:{" "}
                      <strong>@{order.seller?.username || "Seller"}</strong> (
                      {order.seller?.phone_number || "N/A"})
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {order.buyer?.phone_number && (
                        <a
                          href={`https://wa.me/${formatWhatsAppPhone(order.buyer.phone_number)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sx-subtle border border-sx-border text-[11px] font-bold text-sx-ink"
                        >
                          <MessageCircle className="w-3 h-3 text-sx-green-text" />
                          <span>WhatsApp Buyer</span>
                        </a>
                      )}
                      {order.seller?.phone_number && (
                        <a
                          href={`https://wa.me/${formatWhatsAppPhone(order.seller.phone_number)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sx-subtle border border-sx-border text-[11px] font-bold text-sx-ink"
                        >
                          <MessageCircle className="w-3 h-3 text-sx-green-text" />
                          <span>WhatsApp Seller</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {order.submittedReceipt && (
                      <span className="text-[11px] text-sx-amber-text font-semibold">
                        Receipt claim pending independent statement verification
                      </span>
                    )}
                    {order.submittedReceipt && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-sx-red-text"
                        onClick={() => { setRejectTarget(order); setStmtRef(""); setStmtNote(""); }}
                      >
                        Reject Receipt Claim
                      </Button>
                    )}
                    <span className="text-[11px] text-sx-amber-text max-w-xs">
                      Reconcile the Till statement and the provider before changing this order; a super admin can then close it via Orders &amp; Escrow → Reconcile Pending Checkout (statement evidence required) or reject the dead receipt claim here.
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-sx-amber-text" />
                <span>Reject Receipt Claim — Order #{rejectTarget.order_number}</span>
              </h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="text-sx-muted hover:text-sx-ink" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Buyer claimed receipt <code className="font-mono">{rejectTarget.submittedReceipt}</code>. This marks only buyer-submitted claim rows (pending/processing, no provider request IDs) as failed. Live provider attempts and completed payments are never touched. Super admin + Till statement evidence required.
            </p>
            <div className="space-y-2">
              <label htmlFor="reject-stmt-ref" className="block text-xs font-semibold text-sx-ink-soft">
                Till Statement Reference (Required)
              </label>
              <input
                id="reject-stmt-ref"
                type="text"
                maxLength={80}
                value={stmtRef}
                onChange={(e) => setStmtRef(e.target.value)}
                placeholder="e.g. STMT-2026-12-07-001"
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs font-mono text-sx-ink focus:outline-none focus:border-sx-green"
              />
              <label htmlFor="reject-stmt-note" className="block text-xs font-semibold text-sx-ink-soft">
                What You Checked (Required)
              </label>
              <textarea
                id="reject-stmt-note"
                maxLength={400}
                rows={3}
                value={stmtNote}
                onChange={(e) => setStmtNote(e.target.value)}
                placeholder="e.g. Till 1572931, 2026-12-01 to 2026-12-07, claimed code not present; no transfer from this buyer."
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              />
              <p className="text-[11px] text-sx-muted">Recorded outcome: <code className="font-mono">no_transfer</code>. If the Till shows the money, stop — reconcile instead of rejecting.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRejectTarget(null)}>
                Keep Open
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busy}
                disabled={busy || stmtRef.trim().length < 4 || stmtNote.trim().length < 10}
                onClick={() => void submitReject()}
              >
                Reject Claim
              </Button>
            </div>
          </div>
        </div>
      )}

      {subView === "history" && !loadError && !loading && (
        <div className="rounded-2xl bg-sx-card border border-sx-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-sx-subtle border-b border-sx-border text-[11px] uppercase text-sx-muted">
                <tr>
                  <th className="p-3.5">Order</th>
                  <th className="p-3.5">Buyer &amp; Phone</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">M-Pesa Receipt</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Details</th>
                  <th className="p-3.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sx-border">
                {recentPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-sx-subtle/50">
                    <td className="p-3.5 font-mono font-bold text-sx-ink">
                      {p.order?.order_number ? `#${p.order.order_number}` : String(p.order_id || "").slice(0, 8)}
                    </td>
                    <td className="p-3.5">
                      <span className="font-semibold text-sx-ink block">
                        @{p.buyer?.username || "buyer"}
                      </span>
                      <span className="font-mono text-[10px] text-sx-muted">{p.phone_number}</span>
                    </td>
                    <td className="p-3.5 font-mono font-bold text-sx-green-text">
                      {formatCurrency(p.amount, p.currency || "KES")}
                    </td>
                    <td className="p-3.5 font-mono text-sx-ink">{p.mpesa_receipt_number || "—"}</td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          p.status === "completed"
                            ? "bg-sx-green-tint text-sx-green-text"
                            : p.status === "failed"
                            ? "bg-sx-red-tint text-sx-red-text"
                            : "bg-sx-amber-tint text-sx-amber-text"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-sx-muted max-w-xs truncate">{p.result_desc || "—"}</td>
                    <td className="p-3.5 text-sx-muted whitespace-nowrap">
                      {new Date(p.created_at).toLocaleString("en-KE")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subView === "receipts" && !loadError && !loading && (
        <div className="rounded-2xl bg-sx-card border border-sx-border overflow-hidden">
          <div className="p-4 border-b border-sx-border bg-sx-subtle flex items-center gap-2 text-xs text-sx-muted">
            <Receipt className="w-4 h-4 text-sx-green-text" />
            <span>
              Immutable provider settlement records written atomically by Daraja webhooks &amp; STK query verifications.
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-sx-subtle border-b border-sx-border text-[11px] uppercase text-sx-muted">
                <tr>
                  <th className="p-3.5">Receipt Number</th>
                  <th className="p-3.5">Source</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Method</th>
                  <th className="p-3.5">Entity ID</th>
                  <th className="p-3.5">Verified At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sx-border">
                {settlementReceipts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-sx-muted">
                      No settlement receipts recorded yet.
                    </td>
                  </tr>
                ) : (
                  settlementReceipts.map((r) => (
                    <tr key={r.receipt_number} className="hover:bg-sx-subtle/50">
                      <td className="p-3.5 font-mono font-bold text-sx-green-text">
                        {r.receipt_number}
                      </td>
                      <td className="p-3.5 font-mono text-sx-ink">{r.source}</td>
                      <td className="p-3.5 font-mono font-bold text-sx-ink">
                        {formatCurrency(r.amount || 0)}
                      </td>
                      <td className="p-3.5 font-mono text-sx-muted">
                        {r.provider} · {r.verification_method}
                      </td>
                      <td className="p-3.5 font-mono text-[11px] text-sx-muted">{r.entity_id}</td>
                      <td className="p-3.5 text-sx-muted whitespace-nowrap">
                        {new Date(r.verified_at || r.created_at).toLocaleString("en-KE")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
}
