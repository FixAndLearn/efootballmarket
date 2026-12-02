"use client";

import { getButtonClasses } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { ShieldAlert, X } from "lucide-react";
import Link from "next/link";

export interface WithdrawModalProps {
  availableBalance: number;
  escrowBalance?: number;
  isOpen: boolean;
  onClose: () => void;
}

export function WithdrawModal({ availableBalance, escrowBalance = 0, isOpen, onClose }: WithdrawModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="withdrawal-pause-title"
        className="relative w-full max-w-md rounded-2xl border border-sx-amber-border bg-sx-card p-6 shadow-2xl space-y-4">
        <button type="button" onClick={onClose} aria-label="Close withdrawal information"
          className="absolute top-4 right-4 text-sx-muted hover:text-sx-ink">
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3 text-sx-amber-text">
          <ShieldAlert className="w-6 h-6 shrink-0" />
          <h3 id="withdrawal-pause-title" className="text-base font-bold">New withdrawals are paused</h3>
        </div>
        <p className="text-sm text-sx-ink-soft">
          M-Pesa payout initiation and balance restoration need statement-backed reconciliation.
          We are not accepting new withdrawal requests or reserving more of your balance while this is reviewed.
          A timeout or missing payout reference does not prove a transfer did not occur.
        </p>
        <div className="rounded-xl border border-sx-border bg-sx-subtle p-3 text-xs space-y-1">
          <p>Recorded available balance: <strong>{formatCurrency(availableBalance)}</strong></p>
          {escrowBalance > 0 && <p>Held in order escrow: <strong>{formatCurrency(escrowBalance)}</strong></p>}
        </div>
        <p className="text-xs text-sx-muted">
          Existing withdrawal requests remain in your payout history. If one is pending or processing,
          contact the Escrow Desk with its withdrawal ID; do not request a second payout.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/seller/earnings" onClick={onClose}
            className={getButtonClasses({ variant: "outline", size: "sm" })}>
            View payout history
          </Link>
          <Link href="/contact" onClick={onClose}
            className={getButtonClasses({ variant: "primary", size: "sm" })}>
            Contact Escrow Desk
          </Link>
        </div>
      </div>
    </div>
  );
}
