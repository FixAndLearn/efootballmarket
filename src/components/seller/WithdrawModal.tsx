"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { formatCurrency } from "@/lib/utils";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { ArrowUpRight, CheckCircle2, Phone, X, AlertCircle, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";

export interface WithdrawModalProps {
  availableBalance: number;
  escrowBalance?: number;
  minWithdrawalAmount?: number;
  defaultPhoneNumber?: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function WithdrawModal({
  availableBalance,
  escrowBalance = 0,
  minWithdrawalAmount = 200,
  defaultPhoneNumber = "",
  isOpen,
  onClose,
  onSuccess,
}: WithdrawModalProps) {
  const [amount, setAmount] = useState("");
  const [phoneNumber, setPhoneNumber] = useState(defaultPhoneNumber);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    setSuccess(false);
    if (defaultPhoneNumber && defaultPhoneNumber !== "+254700000000") {
      setPhoneNumber((prev) => prev || defaultPhoneNumber);
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, defaultPhoneNumber, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const parsedAmount = Number(amount);
    if (parsedAmount > availableBalance) {
      setError("Withdrawal amount cannot exceed available balance.");
      setLoading(false);
      return;
    }

    if (parsedAmount < minWithdrawalAmount) {
      setError(`Minimum withdrawal amount is KES ${minWithdrawalAmount.toLocaleString()}.`);
      setLoading(false);
      return;
    }

    const normPhone = normalizePhoneNumber(phoneNumber.trim());
    if (!normPhone.isValid) {
      setError("Please enter a valid Safaricom phone number (e.g. +254 7XX XXX XXX or 07XXXXXXXX).");
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsedAmount,
          phoneNumber: normPhone.international,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit withdrawal");

      setSuccess(true);
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 2000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-md bg-pitch-surface border border-pitch-border rounded-2xl shadow-2xl p-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close withdraw modal"
          className="absolute top-4 right-4 text-sx-muted hover:text-sx-ink transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-5 border-b border-pitch-border/60 pb-4">
          <div className="w-10 h-10 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-sx-ink">Withdraw Earnings</h3>
            <p className="text-xs text-sx-muted">Request a manually reviewed M-Pesa withdrawal</p>
          </div>
        </div>

        {success ? (
          <div className="text-center py-6 space-y-3">
            <div className="w-12 h-12 rounded-full bg-sx-green-tint border border-emerald-500 text-sx-green-text mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h4 className="text-base font-bold text-sx-ink">Withdrawal Submitted!</h4>
            <p className="text-xs text-sx-ink-soft">
              Your request is queued for manual review. This system has not sent an M-Pesa transfer; check Seller Earnings for status updates.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="p-3 rounded-xl bg-pitch-card border border-pitch-border flex items-center justify-between text-xs">
              <span className="text-sx-muted">Withdrawable Balance:</span>
              <span className="font-bold text-sx-green-text text-sm font-mono">
                {formatCurrency(availableBalance)}
              </span>
            </div>

            {escrowBalance > 0 && (
              <div className="p-3 rounded-xl bg-sx-amber-tint border border-sx-amber-border flex items-start gap-2.5 text-xs text-sx-amber-text">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-sx-amber-text" />
                <span>
                  <strong>{formatCurrency(escrowBalance)}</strong> is currently in escrow. It will move to your Available Balance once the buyer confirms receipt of the account.
                </span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Input
              label="Withdrawal Amount (KES)"
              type="number"
              min={minWithdrawalAmount}
              max={availableBalance}
              placeholder="e.g. 500"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              helperText={`Minimum withdrawal threshold: KES ${minWithdrawalAmount.toLocaleString()} (Up to ${formatCurrency(availableBalance)})`}
              required
            />

            <Input
              label="M-Pesa Phone Number"
              type="text"
              placeholder="e.g. +254 7XX XXX XXX or 07XXXXXXXX"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              leftIcon={<Phone className="w-4 h-4" />}
              helperText="Requested destination for a withdrawal that is arranged manually after review."
              required
            />

            <Button
              type="submit"
              variant="gold"
              size="md"
              className="w-full mt-2"
              isLoading={loading}
              disabled={availableBalance < minWithdrawalAmount}
            >
              {availableBalance < minWithdrawalAmount
                ? `Minimum KES ${minWithdrawalAmount.toLocaleString()} Required`
                : "Confirm M-Pesa Withdrawal"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
