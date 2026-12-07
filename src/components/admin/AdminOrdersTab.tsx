"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  Search,
  Unlock,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";
import { refundQueueFallbackPage } from "@/lib/admin/refundQueuePagination";
import { heldSellerReserve } from "@/lib/admin/heldSellerReserve";

interface AdminOrdersTabProps {
  onFeedback: (fb: { type: "success" | "error"; message: string } | null) => void;
}

type OrderFilter =
  | "all"
  | "refund_pending"
  | "in_escrow"
  | "disputed"
  | "ready_release"
  | "stale_pending"
  | "completed"
  | "cancelled";

export function AdminOrdersTab({ onFeedback }: AdminOrdersTabProps) {
  const [orders, setOrders] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const loadEpoch = useRef(0);

  // Modals
  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [refundRef, setRefundRef] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<any | null>(null);
  const [stmtRef, setStmtRef] = useState("");
  const [stmtNote, setStmtNote] = useState("");

  const loadOrders = useCallback(async () => {
    const requestId = ++loadEpoch.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/orders?filter=${filter}&page=${filter === "refund_pending" ? page : 0}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.orders) || !data.summary ||
          !Number.isSafeInteger(data.summary.totalOrders) || data.summary.totalOrders < 0 ||
          !Number.isSafeInteger(data.summary.refundPending) || data.summary.refundPending < 0) {
        throw new Error(data.error || "Could not load a complete order queue.");
      }
      if (requestId !== loadEpoch.current) return;
      for (const order of data.orders) {
        if (filter === "refund_pending" && order.escrow?.escrow_state !== "refund_pending") {
          throw new Error("Refund page includes an unverified escrow state. Refresh before reconciling payouts.");
        }
        if (order.escrow?.escrow_state === "refund_pending") heldSellerReserve(order.escrow);
      }
      const effectivePageSize = filter === "refund_pending" ? data.pageSize : 100;
      const fallbackPage = filter === "refund_pending"
        ? refundQueueFallbackPage(page, effectivePageSize, data.summary.refundPending, data.orders.length)
        : null;
      if (fallbackPage !== null) {
        setOrders([]);
        setSummary(null);
        setPage(fallbackPage);
        return;
      }
      setOrders(data.orders);
      setSummary(data.summary);
      setPageSize(effectivePageSize);
    } catch (err: any) {
      if (requestId !== loadEpoch.current) return;
      setOrders([]);
      setSummary(null);
      onFeedback({ type: "error", message: err?.message || "Failed to load orders. Do not treat the queue as clear." });
    } finally {
      if (requestId === loadEpoch.current) setLoading(false);
    }
  }, [filter, page, onFeedback]);

  useEffect(() => {
    void loadOrders();
    return () => { loadEpoch.current += 1; };
  }, [loadOrders]);

  const filtered = useMemo(() => {
    if (!search.trim()) return orders;
    const q = search.toLowerCase();
    return orders.filter((o) =>
      `${o.order_number} ${o.listing?.title || ""} ${o.buyer?.username || ""} ${o.seller?.username || ""} ${o.buyer?.phone_number || ""} ${o.latestPayment?.mpesa_receipt_number || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [orders, search]);

  const runAction = async (body: Record<string, unknown>) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Order action failed");
      onFeedback({ type: "success", message: data.message });
      setRefundTarget(null);
      setRefundRef("");
      setRefundNote("");
      setCancelTarget(null);
      setReleaseTarget(null);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      await loadOrders();
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Order action failed" });
    } finally {
      setBusy(false);
    }
  };

  const statusBadge = (status: string, escrowState?: string) => {
    if (escrowState === "refund_pending") {
      return "bg-sx-red-tint text-sx-red-text border-sx-red-border";
    }
    if (status === "completed") return "bg-sx-green-tint text-sx-green-text border-sx-green-border";
    if (status === "disputed") return "bg-sx-red-tint text-sx-red-text border-sx-red-border";
    if (["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window"].includes(status)) {
      return "bg-sx-info-tint text-sx-info-text border-sx-info-border";
    }
    if (status === "payment_pending") return "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border";
    return "bg-sx-stone text-sx-muted border-sx-border";
  };

  const recentCounts = summary?.countScope === "recent_orders";
  const filterOptions: { id: OrderFilter; label: string; count?: number }[] = [
    { id: "all", label: "All Orders (recent view)", count: summary?.totalOrders },
    { id: "refund_pending", label: "Refunds Due", count: summary?.refundPending },
    { id: "in_escrow", label: "In Escrow", count: recentCounts ? summary?.inEscrow : undefined },
    { id: "disputed", label: "Disputed", count: recentCounts ? summary?.disputed : undefined },
    { id: "ready_release", label: "Expired Window", count: recentCounts ? summary?.readyToRelease : undefined },
    { id: "stale_pending", label: "Payment Pending", count: recentCounts ? summary?.paymentPending : undefined },
    { id: "completed", label: "Completed", count: recentCounts ? summary?.completed : undefined },
    { id: "cancelled", label: "Cancelled" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-info-text text-xs font-bold uppercase tracking-wider mb-1">
            <PackageCheck className="w-3.5 h-3.5" />
            <span>End-to-End Escrow Ledger</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            Orders &amp; Escrow Monitor
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Track live escrow holds, settle <code className="font-mono">refund_pending</code> cases, release expired inspection windows, and cancel abandoned checkouts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-[230px]">
            <Search className="w-3.5 h-3.5 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Order #, buyer, seller, M-Pesa..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-sx-card border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => void loadOrders()} isLoading={loading}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Filter pills */}
      <div className="flex flex-wrap gap-1.5">
        {filterOptions.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              loadEpoch.current += 1;
              setFilter(opt.id);
              setPage(0);
              setSearch("");
              setOrders([]);
              setSummary(null);
              setLoading(true);
            }}
            className={`px-3 py-1.5 rounded-full border text-xs font-bold transition ${
              filter === opt.id
                ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                : "bg-sx-card border-sx-border text-sx-muted hover:text-sx-ink"
            }`}
          >
            {opt.label}
            {typeof opt.count === "number" && (
              <span className="ml-1.5 opacity-80 font-mono">({opt.count})</span>
            )}
          </button>
        ))}
      </div>

      {summary && <p role="status" className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-3 text-xs text-sx-amber-text">
        {filter === "refund_pending"
          ? `Refunds Due is an exact queue: ${summary.refundPending} open, showing page ${page + 1} (${orders.length} cases). Search applies only to this page; use the page controls for older refunds.`
          : `Recent-order preview: ${summary.recentOrdersShown} of ${summary.totalOrders} orders. Status pill counts other than Refunds Due reflect this preview, not the full ledger. Choose Refunds Due for the complete paged refund queue.`}
      </p>}
      {loading && orders.length === 0 ? (
        <div className="p-10 text-center text-xs text-sx-muted">Loading orders &amp; escrow accounts...</div>
      ) : !summary ? (
        <div role="alert" className="rounded-2xl border border-sx-red-border bg-sx-red-tint p-8 text-center text-xs text-sx-red-text">Orders and refund totals could not be confirmed. Retry before deciding the queue is clear.</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-sx-border bg-sx-card p-10 text-center space-y-2">
          {search.trim() ? <Search className="w-7 h-7 text-sx-muted mx-auto" />
            : <CheckCircle2 className="w-7 h-7 text-sx-green-text mx-auto" />}
          <p className="text-sm font-bold text-sx-ink">{search.trim() ? "No matches on this page" : "No orders in this view"}</p>
          <p className="text-xs text-sx-muted">{search.trim()
            ? "Search only covers the visible page. Clear it or use the page controls to inspect older cases."
            : "Adjust filters to inspect other transactions. Only Refunds Due has an exact, paged queue."}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((o) => {
            const escrow = o.escrow;
            const isRefundPending = escrow?.escrow_state === "refund_pending";
            const canCancelAbandoned = o.status === "payment_pending" && o.latestPayment?.status !== "completed";
            const canReleaseExpired = o.inspectionExpired || o.recallExpired;

            return (
              <div
                key={o.id}
                className={`rounded-2xl border p-4 sm:p-5 bg-sx-card space-y-3 ${
                  isRefundPending ? "border-sx-red-border" : "border-sx-border"
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-sx-ink">
                        #{o.order_number}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase ${statusBadge(
                          o.status,
                          escrow?.escrow_state
                        )}`}
                      >
                        {isRefundPending ? "REFUND PENDING" : o.status.replace(/_/g, " ")}
                      </span>
                      {escrow?.escrow_state && (
                        <span className="px-2 py-0.5 rounded-full bg-sx-subtle border border-sx-border text-[10px] font-mono text-sx-muted">
                          Escrow: {escrow.escrow_state}
                        </span>
                      )}
                      {o.isStalePending && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-[10px] font-bold">
                          <Clock className="w-3 h-3" /> Stale &gt;24h
                        </span>
                      )}
                      {canReleaseExpired && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[10px] font-bold">
                          Window Elapsed · Verify Ledger
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-bold text-sx-ink truncate">
                      {o.listing?.title || "Squad Order"}
                      {o.order_type === "swap" && o.swap_summary ? ` (Swap: ${o.swap_summary})` : ""}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-sx-muted">
                      <span>
                        Buyer: <strong className="text-sx-ink-soft">@{o.buyer?.username || "buyer"}</strong>{" "}
                        {o.buyer?.phone_number ? `(${formatDisplayPhone(o.buyer.phone_number)})` : ""}
                      </span>
                      <span>
                        Seller: <strong className="text-sx-ink-soft">@{o.seller?.username || "seller"}</strong>{" "}
                        {o.seller?.phone_number ? `(${formatDisplayPhone(o.seller.phone_number)})` : ""}
                      </span>
                      {o.latestPayment?.mpesa_receipt_number && (
                        <span className="font-mono text-sx-green-text">
                          M-Pesa: {o.latestPayment.mpesa_receipt_number}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                    <div className="sm:text-right">
                      <p className="text-sm font-black font-mono text-sx-green-text">
                        {formatCurrency(o.total_amount, o.currency || "KES")}
                      </p>
                      <p className="text-[10px] font-mono text-sx-muted">
                        Net seller: {formatCurrency(o.seller_net_amount || 0, o.currency || "KES")} · Fee:{" "}
                        {formatCurrency(o.platform_fee || 0, o.currency || "KES")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/orders/${o.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sx-border bg-sx-subtle text-xs font-semibold text-sx-ink hover:border-sx-border-strong"
                      >
                        <span>Order Room</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>

                      {o.buyer?.phone_number && (
                        <a
                          href={`https://wa.me/${formatWhatsAppPhone(o.buyer.phone_number)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-sx-green-border bg-sx-green-tint text-sx-green-text text-[11px] font-bold"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>Buyer</span>
                        </a>
                      )}
                      {o.seller?.phone_number && (
                        <a
                          href={`https://wa.me/${formatWhatsAppPhone(o.seller.phone_number)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-sx-border bg-sx-subtle text-sx-ink-soft text-[11px] font-bold"
                        >
                          <MessageCircle className="w-3 h-3 text-sx-green-text" />
                          <span>Seller</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {/* Operational Actions Row */}
                {(isRefundPending || canCancelAbandoned || canReleaseExpired) && (
                  <div className="pt-3 border-t border-sx-border flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-sx-muted font-mono">
                      Created {new Date(o.created_at).toLocaleString("en-KE")}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {isRefundPending && (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setRefundTarget(o);
                            setRefundRef("");
                            setRefundNote("");
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark Manual Refund Sent</span>
                        </Button>
                      )}
                      {canReleaseExpired && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => setReleaseTarget(o)}
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Review Escrow Deadline</span>
                        </Button>
                      )}
                      {canCancelAbandoned && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCancelTarget(o);
                            setStmtRef("");
                            setStmtNote("");
                          }}
                          className="text-sx-red-text"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reconcile Pending Checkout</span>
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {filter === "refund_pending" && summary && summary.refundPending > pageSize && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-sx-border bg-sx-card p-3 text-xs text-sx-ink-soft">
          <span>Page {page + 1} of {Math.ceil(summary.refundPending / pageSize)} · {summary.refundPending} refunds due</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={loading || page === 0}
              onClick={() => { loadEpoch.current += 1; setOrders([]); setSummary(null); setLoading(true); setPage((value) => value - 1); }}>
              Previous
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={loading || (page + 1) * pageSize >= summary.refundPending}
              onClick={() => { loadEpoch.current += 1; setOrders([]); setSummary(null); setLoading(true); setPage((value) => value + 1); }}>
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Modal: Mark Manual Refund Completed */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-sx-red-text" />
                <span>Confirm Manual Buyer Refund</span>
              </h3>
              <button type="button" onClick={() => setRefundTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Order <strong>#{refundTarget.order_number}</strong> · Refund due to{" "}
              <strong>@{refundTarget.buyer?.username || "buyer"}</strong> (
              {formatDisplayPhone(refundTarget.buyer?.phone_number || "")}). Enter the M-Pesa transaction code after completing the manual transfer.
            </p>
            <p className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-3 text-xs text-sx-amber-text">
              Order gross: {formatCurrency(refundTarget.total_amount, refundTarget.currency || "KES")}. Seller reserve still held: {formatCurrency(
                heldSellerReserve(refundTarget.escrow), refundTarget.currency || "KES"
              )}. Confirm the buyer transfer amount, recipient, provider receipt and any platform-fee difference against the payment and claim ledger. This button only records an already-sent transfer; it never sends M-Pesa funds. Stop if the reserve or amounts do not reconcile.
            </p>
            {heldSellerReserve(refundTarget.escrow) <= 0 && <p role="alert" className="text-xs font-semibold text-sx-red-text">
              No held seller reserve remains. Completion is blocked; reconcile the order and already-released funds with finance before acting.
            </p>}
            <div className="space-y-2">
              <label htmlFor="admin-manual-refund-reference" className="block text-xs font-semibold text-sx-ink-soft">
                M-Pesa Refund Receipt Code (Required)
              </label>
              <input
                id="admin-manual-refund-reference"
                type="text"
                maxLength={64}
                value={refundRef}
                onChange={(e) => setRefundRef(e.target.value.toUpperCase())}
                placeholder="e.g. TKL8A7P2M1"
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs font-mono text-sx-ink focus:outline-none focus:border-sx-green"
              />
              <label htmlFor="admin-manual-refund-note" className="block text-xs font-semibold text-sx-ink-soft">
                Internal Note (Optional)
              </label>
              <input
                id="admin-manual-refund-note"
                type="text"
                maxLength={500}
                value={refundNote}
                onChange={(e) => setRefundNote(e.target.value)}
                placeholder="e.g. Sent via Safaricom M-Pesa directly to buyer"
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRefundTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busy}
                disabled={refundRef.trim().length < 4 || heldSellerReserve(refundTarget.escrow) <= 0}
                onClick={() =>
                  void runAction({
                    action: "mark_refund_completed",
                    orderId: refundTarget.id,
                    refundReference: refundRef.trim(),
                    note: refundNote.trim() || undefined,
                  })
                }
              >
                Record Refund Completed
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Stale checkouts and expired windows require an external-money review.
          Display the evidence queue, but never offer a client-side release. */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-sx-amber-text" />
                <span>Reconcile Pending Checkout</span>
              </h3>
              <button type="button" onClick={() => setCancelTarget(null)} className="text-sx-muted hover:text-sx-ink" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Order <strong>#{cancelTarget.order_number}</strong> may have a Manual Till transfer even without a payment row. Verify the Till 1572931 statement and the provider for this buyer/amount and date range first. Cancelling marks the order <code className="font-mono">cancelled</code>, closes an untouched pending escrow, and clears the listing reservation. Super admin only.
            </p>
            <div className="space-y-2">
              <label htmlFor="admin-stmt-ref" className="block text-xs font-semibold text-sx-ink-soft">
                Till Statement Reference (Required)
              </label>
              <input
                id="admin-stmt-ref"
                type="text"
                maxLength={80}
                value={stmtRef}
                onChange={(e) => setStmtRef(e.target.value)}
                placeholder="e.g. STMT-2026-12-07-001"
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs font-mono text-sx-ink focus:outline-none focus:border-sx-green"
              />
              <label htmlFor="admin-stmt-note" className="block text-xs font-semibold text-sx-ink-soft">
                What You Checked (Required)
              </label>
              <textarea
                id="admin-stmt-note"
                maxLength={400}
                rows={3}
                value={stmtNote}
                onChange={(e) => setStmtNote(e.target.value)}
                placeholder="e.g. Till 1572931, 2026-12-01 to 2026-12-07, no transfer from the buyer matching this order amount."
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              />
              <p className="text-[11px] text-sx-muted">Recorded outcome: <code className="font-mono">no_transfer</code> — nothing arrived. If money DID arrive, stop and reconcile manually; do not cancel.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
                Keep Open
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busy}
                disabled={busy || stmtRef.trim().length < 4 || stmtNote.trim().length < 10}
                onClick={() =>
                  void runAction({
                    action: "cancel_abandoned_order",
                    orderId: cancelTarget.id,
                    statementReference: stmtRef.trim(),
                    statementOutcome: "no_transfer",
                    evidenceNote: stmtNote.trim(),
                  })
                }
              >
                Cancel Abandoned Order
              </Button>
            </div>
          </div>
        </div>
      )}

      {releaseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink flex items-center gap-2">
                <Unlock className="w-4 h-4 text-sx-green-text" />
                <span>Release Held Recall Remainder</span>
              </h3>
              <button type="button" onClick={() => setReleaseTarget(null)} className="text-sx-muted hover:text-sx-ink" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Order <strong>#{releaseTarget.order_number}</strong> releases through the atomic remainder RPC only: <code className="font-mono">recall_window</code> status, deadline elapsed, and no open claim or dispute. The initial 80% was already released; this pays the held 20% to the seller. It cannot pay 100% and cannot release early.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setReleaseTarget(null)}>
                Keep Held
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={busy}
                disabled={busy}
                onClick={() => void runAction({ action: "release_expired_escrow", orderId: releaseTarget.id })}
              >
                Release Held Remainder
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
