"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";

/** Evidence review; clearance requires the separate flag-gated super-admin action. */
export function ListingPaymentHistoryReview() {
  const [listingId, setListingId] = useState("");
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadHistory() {
    setLoading(true); setError(null); setResult(null);
    try {
      const response = await fetch(`/api/admin/payments/listing-history?listingId=${encodeURIComponent(listingId.trim())}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.listing || !Array.isArray(data.orders)) {
        throw new Error(data.error || "Could not load listing evidence.");
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load listing evidence.");
    } finally { setLoading(false); }
  }

  async function load(event: React.FormEvent) {
    event.preventDefault();
    await loadHistory();
  }

  return (
    <section className="rounded-2xl bg-sx-card border border-sx-border p-4 sm:p-5 space-y-4">
      <div>
        <h3 className="font-bold text-sx-ink">Listing payment history review</h3>
        <p className="text-xs text-sx-muted mt-1">Enter a listing ID to inspect all linked purchase and swap orders, including cancelled orders without payment records. This view does not reopen a listing.</p>
      </div>
      <form onSubmit={load} className="flex flex-col sm:flex-row gap-2">
        <label className="sr-only" htmlFor="review-listing-id">Listing ID</label>
        <input id="review-listing-id" value={listingId} disabled={loading} required
          onChange={(event) => { setListingId(event.target.value); setResult(null); setError(null); }}
          placeholder="Listing ID (UUID)" className="min-w-0 flex-1 rounded-lg border border-sx-border bg-sx-card px-3 py-2 text-sm text-sx-ink" />
        <Button type="submit" size="sm" isLoading={loading} disabled={loading}>Review history</Button>
      </form>
      {error && <p role="alert" className="text-sm text-sx-amber-text">{error}</p>}
      {result && (
        <div className="space-y-3 text-xs">
          <p className="rounded-lg bg-sx-amber-tint border border-sx-amber-border p-3 text-sx-amber-text">{result.warning}</p>
          <div className="text-sx-ink">
            <p className="font-bold">{result.listing.title} · {result.listing.status}</p>
            <p className="font-mono break-all">Listing {result.listing.id} · Reserved order: {result.listing.reserved_order_id || "none recorded"}</p>
            <p>Loaded orders: {result.orders.length}. Missing records are not evidence that no Till transfer occurred.</p>
          </div>
          {result.canApproveClearance && result.orders.length > 0 && <ListingClearanceApproval listingId={result.listing.id} />}
          {result.orders.map((order: any) => (
            <div key={order.id} className="rounded-xl border border-sx-border p-3 space-y-2">
              <p className="font-bold text-sx-ink">{order.order_number} · {order.status} · {formatCurrency(order.total_amount, order.currency)} · {order.order_type}</p>
              <p className="text-sx-muted font-mono break-all">Order {order.id} · Created {order.created_at} · Protocol {order.checkout_protocol_version} · Buyer {order.buyer_id || "unknown"} · Seller {order.seller_id || "unknown"}</p>
              {order.order_type === "swap" && <p className="text-sx-muted font-mono break-all">Primary listing {order.listing_id || "—"} · Swap listing {order.swap_buyer_listing_id || "—"}</p>}
              {order.escrow.map((escrow: any) => <p key={escrow.id} className="text-sx-muted">Escrow: {escrow.escrow_state} · Held {escrow.held_amount == null ? "not recorded" : formatCurrency(escrow.held_amount)} · Initial release {escrow.initial_release_amount == null ? "not recorded" : formatCurrency(escrow.initial_release_amount)}</p>)}
              {order.escrow.length === 0 && <p className="text-sx-amber-text">No escrow row recorded.</p>}
              {order.observations.map((observation: any) => (
                <p key={observation.id} className="text-sx-muted break-all">Recorded {observation.created_at} · {observation.evidence_source} · {observation.reported_outcome} · Reference {observation.evidence_reference} {observation.coverage_start && `· Coverage ${observation.coverage_start} to ${observation.coverage_end}`} · Actor {observation.actor_id}</p>
              ))}
              <EvidenceObservationForm listingId={result.listing.id} orderId={order.id} attempts={order.attempts} onRecorded={loadHistory} />
              {order.attempts.length === 0 ? <p className="text-sx-amber-text font-bold">No payment row recorded. Manual Till instructions may still have been shown.</p> : order.attempts.map((attempt: any) => (
                <div key={attempt.id} className="bg-sx-subtle rounded-lg p-2 space-y-1 text-sx-muted break-all">
                  <p className="font-bold text-sx-ink">{attempt.payment_method} · {attempt.status} · {formatCurrency(attempt.amount, attempt.currency)} · {attempt.created_at}</p>
                  <p className="font-mono">Attempt {attempt.id} · Checkout {attempt.checkout_request_id || "—"} · Merchant {attempt.merchant_request_id || "—"}</p>
                  <p>Phone {attempt.phone_number || "—"} · Provider result {attempt.result_code ?? "—"}: {attempt.result_desc || "—"}</p>
                  <p>Recorded receipt: {attempt.mpesa_receipt_number || "—"} · Buyer claim: {attempt.submittedReceipt || "—"}</p>
                  {attempt.settlementReceipts.map((receipt: any) => <p key={receipt.receipt_number}>Ledger receipt {receipt.receipt_number} · {receipt.provider} / {receipt.verification_method} · {receipt.verified_at}</p>)}
                  {attempt.settlementReceipts.length === 0 && <p>No linked settlement receipt in the local ledger.</p>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function EvidenceObservationForm({ listingId, orderId, attempts, onRecorded }: { listingId: string; orderId: string; attempts: any[]; onRecorded: () => Promise<void> }) {
  const [source, setSource] = useState("customer_report");
  const [outcome, setOutcome] = useState("unknown");
  const [paymentId, setPaymentId] = useState("");
  const [reference, setReference] = useState("");
  const [coverageStart, setCoverageStart] = useState("");
  const [coverageEnd, setCoverageEnd] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inputClass = "rounded-lg border border-sx-border bg-sx-card px-2 py-2 text-xs text-sx-ink w-full";
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const response = await fetch("/api/admin/payments/listing-history", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, orderId, paymentId: paymentId || null, source, outcome, reference: reference.trim(), coverageStart: source === "merchant_statement" ? coverageStart : null, coverageEnd: source === "merchant_statement" ? coverageEnd : null }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not record the observation.");
      await onRecorded();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not record the observation."); }
    finally { setSaving(false); }
  }
  return (
    <details className="rounded-lg border border-sx-border p-2">
      <summary className="cursor-pointer font-bold text-sx-ink">Record an evidence observation</summary>
      <p className="text-sx-muted mt-2">An assertion is not verification and does not reopen this listing. Confirm the buyer&apos;s identity before recording a buyer commitment. Use an opaque case reference, not names, phone numbers, or receipt details.</p>
      <form onSubmit={submit} className="grid sm:grid-cols-2 gap-2 mt-2">
        <label className="text-sx-muted">Source<select className={inputClass} value={source} onChange={(event) => { setSource(event.target.value); setOutcome("unknown"); }}>
          <option value="customer_report">Customer report</option><option value="provider_record">Provider record</option><option value="merchant_statement">Merchant statement</option>
        </select></label>
        <label className="text-sx-muted">Reported outcome<select className={inputClass} value={outcome} onChange={(event) => setOutcome(event.target.value)}>
          <option value="unknown">Unknown</option><option value="settled">Settled</option>
          {source === "customer_report" && <><option value="cancelled">Customer reports cancelled</option><option value="failed">Customer reports failed</option></>}
          {source === "provider_record" && <><option value="final_cancellation_no_charge">Provider confirms final cancellation with no charge</option><option value="final_failure_no_charge">Provider confirms final failure with no charge</option></>}
          {source === "merchant_statement" && <option value="no_matching_credit">No matching credit in statement</option>}
          {source === "customer_report" && <option value="no_future_payment">Buyer confirms they will not pay the old checkout</option>}
        </select></label>
        <label className="text-sx-muted">Payment attempt<select className={inputClass} value={paymentId} onChange={(event) => setPaymentId(event.target.value)}>
          <option value="">Order-level / no payment row</option>{attempts.map((attempt: any) => <option key={attempt.id} value={attempt.id}>{attempt.id} · {attempt.status}</option>)}
        </select></label>
        {source === "merchant_statement" && <>
          <label className="text-sx-muted">Statement coverage starts<input className={inputClass} type="date" required value={coverageStart} onChange={(event) => setCoverageStart(event.target.value)} /></label>
          <label className="text-sx-muted">Statement coverage ends<input className={inputClass} type="date" required value={coverageEnd} onChange={(event) => setCoverageEnd(event.target.value)} /></label>
        </>}
        <label className="text-sx-muted">Opaque evidence reference<input className={inputClass} value={reference} onChange={(event) => setReference(event.target.value)} pattern="[A-Za-z0-9._:-]{5,100}" required /></label>
        {error && <p role="alert" className="text-sx-amber-text sm:col-span-2">{error}</p>}
        <Button type="submit" size="sm" isLoading={saving} disabled={saving}>Record observation</Button>
      </form>
    </details>
  );
}

function ListingClearanceApproval({ listingId }: { listingId: string }) {
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  async function approve() {
    if (!confirmed) return;
    setSaving(true); setMessage("");
    try {
      const response = await fetch("/api/admin/payments/listing-history", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve_clearance", listingId, confirmation: "I verified every buyer, provider attempt, and current merchant statement" }) });
      const data = await response.json();
      setMessage(response.ok ? data.message : data.error || "Clearance could not be confirmed.");
      setConfirmed(false);
    } catch { setMessage("Clearance response was lost. Do not repeat until the review status is checked."); }
    finally { setSaving(false); }
  }
  return <div className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-3 space-y-3">
    <p className="font-bold text-sx-ink">Super-admin clearance review</p>
    <p className="text-sx-amber-text">The system does not independently verify external evidence. Check every prior buyer, final provider result and current statement yourself. A past Till number can still receive a later transfer. Clearance does not cancel, refund or settle any old payment.</p>
    <label className="flex gap-2 text-sx-ink"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> I verified every buyer, provider attempt, and current merchant statement.</label>
    <Button type="button" size="sm" disabled={!confirmed || saving} isLoading={saving} onClick={() => void approve()}>Approve short-lived clearance</Button>
    {message && <p role="status" className="text-sx-ink">{message}</p>}
  </div>;
}
