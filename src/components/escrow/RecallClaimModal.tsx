"use client";

import React, { useState } from "react";
import { isSafeEvidenceUrl } from "@/lib/security/externalEvidence";
import { ShieldAlert, X, Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface RecallClaimModalProps {
  orderId: string;
  orderNumber: string;
  open: boolean;
  onClose: () => void;
  onSubmitted?: () => void;
}

/**
 * Buyer-facing form for reporting that the seller recovered the account.
 *
 * Deliberately separate from DisputeModal: a dispute pauses an order that has
 * not settled, while this freezes the held remainder of a payment that has
 * already partly gone out. Mixing the two would make the outcome ambiguous, and
 * the buyer needs to know exactly what tapping the button does.
 */
export function RecallClaimModal({
  orderId,
  orderNumber,
  open,
  onClose,
  onSubmitted,
}: RecallClaimModalProps) {
  const [description, setDescription] = useState("");
  const [konamiReference, setKonamiReference] = useState("");
  const [evidenceInputs, setEvidenceInputs] = useState<string[]>([""]);
  const [claimId, setClaimId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const close = () => {
    if (submitting) return;
    onClose();
    setDescription("");
    setKonamiReference("");
    setEvidenceInputs([""]);
    setClaimId("");
    setError("");
    setDone(false);
  };

  if (!open) return null;

  const submit = async () => {
    const evidenceUrls = evidenceInputs.map((value) => value.trim()).filter(Boolean);
    if (evidenceUrls.some((url) => !isSafeEvidenceUrl(url))) {
      setError("Use public HTTPS evidence links only (no password, localhost, IP address or shared private access token).");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/recall-claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description,
          konamiNoticeReference: konamiReference || undefined,
          evidenceUrls,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not file the report.");
        return;
      }
      if (!data.claimId) throw new Error("Claim was not confirmed. Check your order before trying again.");
      setClaimId(data.claimId);
      setDone(true);
      onSubmitted?.();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Network error. Check the order before retrying or email support@efootballmarket.co.ke.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="recall-claim-title" className="w-full sm:max-w-lg bg-sx-canvas border border-sx-border-strong rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-sx-border">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-sx-red-text shrink-0 mt-0.5" />
            <div>
              <h3 id="recall-claim-title" className="text-sm font-bold text-sx-ink">Report a recovered account</h3>
              <p className="text-[11px] text-sx-muted mt-0.5">Order #{orderNumber}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={submitting}
            className="p-1 text-sx-muted hover:text-sx-ink disabled:opacity-50"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-3">
            <div className="p-3.5 rounded-xl bg-sx-green-tint border border-sx-green-border">
              <p className="text-xs font-semibold text-sx-green-text">Report received</p>
              <p className="text-[11px] text-sx-ink-soft mt-1 leading-relaxed">
                The held portion of this payment is frozen. An admin will review
                your evidence and respond in the order chat. Keep every email from
                Konami support — that helps the review; a refund is not yet confirmed.
              </p>
              <p className="mt-2 break-all font-mono text-[11px] text-sx-ink-soft">Private case ID: {claimId}</p>
            </div>
            <Button variant="secondary" className="w-full" onClick={close}>
              Close
            </Button>
          </div>
        ) : (
          <div className="p-4 space-y-3.5">
            <div className="p-3 rounded-xl bg-sx-amber-tint border border-sx-amber-border flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-sx-amber-text shrink-0 mt-0.5" />
              <p className="text-[11px] text-sx-ink-soft leading-relaxed">
                Only use this if you genuinely lost access to the account after
                buying it. A false report costs the seller their payout while it is
                reviewed. This flow is only for an active recovery window with a
                positive held seller reserve; if funds were already released,
                contact support for a manual review. Deliberate false reports
                can get your own account restricted.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-sx-ink">
                What happened?
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
                maxLength={4000}
                placeholder="e.g. On 14 Nov I was logged out and could no longer sign in. Konami support told me the registered email had been changed back to the seller's address."
                className="w-full rounded-xl border border-sx-border bg-sx-elevated px-3 py-2 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-border-strong"
              />
              <p className="text-[10px] text-sx-muted">
                {description.trim().length}/20 characters minimum
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-sx-ink">
                Konami support reference <span className="font-normal text-sx-muted">(optional)</span>
              </label>
              <input
                value={konamiReference}
                onChange={(e) => setKonamiReference(e.target.value)}
                maxLength={200}
                placeholder="Ticket or case number from Konami"
                className="w-full rounded-xl border border-sx-border bg-sx-elevated px-3 py-2 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-border-strong"
              />
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold text-sx-ink">Evidence links <span className="font-normal text-sx-muted">(optional, up to five)</span></p>
              <p className="text-[11px] text-sx-muted">Share public HTTPS links to redacted screenshots or Konami notices. Do not include account credentials, OTPs or private share tokens. You can also contact support using your case ID.</p>
              {evidenceInputs.map((value, index) => (
                <div key={index} className="flex gap-2">
                  <input aria-label={`Evidence link ${index + 1}`} type="url" inputMode="url" value={value} maxLength={500} placeholder="https://…" onChange={(event) => setEvidenceInputs((current) => current.map((entry, position) => position === index ? event.target.value : entry))} className="min-w-0 flex-1 rounded-xl border border-sx-border bg-sx-elevated px-3 py-2 text-xs text-sx-ink" />
                  {evidenceInputs.length > 1 && <button type="button" aria-label={`Remove evidence link ${index + 1}`} onClick={() => setEvidenceInputs((current) => current.filter((_, position) => position !== index))} className="min-h-10 px-2 text-xs font-semibold text-sx-red-text">Remove</button>}
                </div>
              ))}
              {evidenceInputs.length < 5 && <button type="button" onClick={() => setEvidenceInputs((current) => [...current, ""])} className="text-xs font-bold text-sx-green-text underline">Add another link</button>}
            </div>

            {error && <p role="alert" className="text-[11px] text-sx-red-text font-semibold">{error}</p>}

            <div className="flex gap-2 pt-1">
              <Button variant="secondary" className="flex-1" onClick={close} disabled={submitting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                onClick={submit}
                disabled={submitting || description.trim().length < 20}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Filing…</span>
                  </>
                ) : (
                  <span>Freeze held funds &amp; report</span>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
