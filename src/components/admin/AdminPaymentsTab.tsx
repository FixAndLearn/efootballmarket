"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Receipt,
  RefreshCw,
  Smartphone,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatWhatsAppPhone } from "@/lib/utils/phone";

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
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [cancelOrderTarget, setCancelOrderTarget] = useState<any | null>(null);

  const loadQueue = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/payments", { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        setPendingOrders(data.pendingOrders || []);
        setRecentPayments(data.recentPayments || []);
        setSettlementReceipts(data.settlementReceipts || []);
        setSummary(data.summary || null);
      }
    } catch {
      // non-blocking
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleRejectReceipt = async (orderId: string, reason?: string) => {
    setBusyId(orderId);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reject_manual_payment",
          orderId,
          reason:
            reason?.trim() ||
            "Submitted M-Pesa receipt code could not be matched on Safaricom Till 1572931 statement.",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reject receipt");
      onFeedback({ type: "success", message: data.message });
      setRejectTarget(null);
      setRejectReason("");
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      await loadQueue();
    } catch (err: any) {
      onFeedback({ type: "error", message: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelAbandoned = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel_abandoned_order",
          orderId,
          reason: "Cancelled unpaid checkout from Payments & Till monitor.",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel order");
      onFeedback({ type: "success", message: data.message });
      setCancelOrderTarget(null);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      await loadQueue();
    } catch (err: any) {
      onFeedback({ type: "error", message: err.message });
    } finally {
      setBusyId(null);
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
            Inspect pending Till claims, payment attempt logs, and verified Daraja settlement receipts ({formatCurrency(summary?.totalSettledKes || 0)} settled).
          </p>
        </div>

        <Button type="button" variant="secondary" size="sm" onClick={() => void loadQueue()} isLoading={loading}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </Button>
      </div>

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
          {pendingOrders.length === 0 ? (
            <div className="p-10 text-center text-xs text-sx-muted space-y-1">
              <CheckCircle2 className="w-7 h-7 text-sx-green-text mx-auto" />
              <p className="font-bold text-sx-ink">No pending orders or manual receipt claims</p>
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
                          Awaiting Deposit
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

                    <p className="text-sm font-bold text-sx-ink line-clamp-1">
                      {order.listing?.title || "Squad Order"}
                    </p>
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
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        disabled={busyId === order.id}
                        onClick={() => {
                          setRejectTarget(order);
                          setRejectReason("");
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject Claim</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === order.id}
                      onClick={() => setCancelOrderTarget(order)}
                      className="text-sx-red-text"
                    >
                      <span>Cancel Unpaid Order</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subView === "history" && (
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

      {subView === "receipts" && (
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

      {/* Reject Claim Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink">Reject Receipt Claim</h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Order <strong>#{rejectTarget.order_number}</strong> · Claimed code:{" "}
              <code className="font-mono font-bold">{rejectTarget.submittedReceipt}</code>.
            </p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Optional reason sent to buyer (default: Receipt did not match Till 1572931 statement)"
              className="w-full rounded-xl border border-sx-border bg-sx-canvas p-3 text-xs text-sx-ink focus:outline-none focus:border-sx-red"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRejectTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busyId === rejectTarget.id}
                onClick={() => void handleRejectReceipt(rejectTarget.id, rejectReason)}
              >
                Reject Claim
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Unpaid Order Modal */}
      {cancelOrderTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink">Cancel Unpaid Order</h3>
              <button type="button" onClick={() => setCancelOrderTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Cancel <strong>#{cancelOrderTarget.order_number}</strong> and release{" "}
              <strong>{cancelOrderTarget.listing?.title || "the squad"}</strong> back to published?
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCancelOrderTarget(null)}>
                Keep Open
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busyId === cancelOrderTarget.id}
                onClick={() => void handleCancelAbandoned(cancelOrderTarget.id)}
              >
                Confirm Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
