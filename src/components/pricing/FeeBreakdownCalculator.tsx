"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Calculator, Lock, ShieldCheck, Wallet } from "lucide-react";
import { calculateEscrowCommission, getCommissionCap } from "@/lib/utils/commission";
import { Button } from "@/components/ui/Button";

const PRESETS = [1500, 3000, 5000, 10000, 20000];

export function FeeBreakdownCalculator({
  feePercent = 5,
}: {
  feePercent?: number;
}) {
  const [rawInput, setRawInput] = useState("5000");

  const parsed = Number(rawInput.replace(/[^\d]/g, "")) || 0;
  const clampedPrice = Math.min(1000000, Math.max(0, Math.floor(parsed)));
  const isValid = clampedPrice >= 100;

  const fee = isValid ? calculateEscrowCommission(clampedPrice, feePercent) : 0;
  const sellerTotal = Math.max(0, clampedPrice - fee);
  const upfront80 = Math.round(sellerTotal * 0.8);
  const held20 = sellerTotal - upfront80;

  const kes = (n: number) => `KES ${n.toLocaleString("en-KE")}`;

  return (
    <div className="rounded-2xl border border-sx-border bg-sx-subtle p-5 sm:p-6 space-y-5 shadow-panel">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-sx-border pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-sx-ink font-display">
              Order Fee &amp; Seller Balance Calculator
            </h3>
            <p className="text-xs text-sx-muted">
              Enter a squad price (min KES 100) to preview buyer cost and the 80/20 seller balance credits. M-Pesa withdrawals are separate.
            </p>
          </div>
        </div>
      </div>

      {/* Input & Presets */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <label htmlFor="calc-price-input" className="flex-1 block space-y-1">
            <span className="text-xs font-semibold text-sx-ink">Squad Price (KES)</span>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-sx-muted">
                KES
              </span>
              <input
                id="calc-price-input"
                type="text"
                inputMode="numeric"
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                placeholder="5000"
                className="w-full h-11 pl-12 pr-4 rounded-xl bg-sx-canvas border border-sx-border text-sm font-mono font-bold text-sx-ink focus:outline-none focus:border-sx-green"
              />
            </div>
          </label>

          <div className="flex flex-wrap items-center gap-1.5 sm:pt-5">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRawInput(String(preset))}
                className={`h-9 px-3 rounded-full border text-xs font-mono font-bold transition-colors cursor-pointer ${
                  clampedPrice === preset
                    ? "bg-sx-green border-sx-green text-white"
                    : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:border-sx-border-strong"
                }`}
              >
                {preset.toLocaleString("en-KE")}
              </button>
            ))}
          </div>
        </div>

        {!isValid && (
          <p className="text-xs text-sx-amber-text font-medium">
            Enter at least KES 100 to calculate the current seller fee and balance credits.
          </p>
        )}
      </div>

      {/* Results Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-sx-canvas border border-sx-border space-y-1">
          <span className="text-[11px] font-semibold text-sx-muted block">Buyer Pays</span>
          <span className="text-lg font-extrabold font-mono text-sx-ink block">
            {isValid ? kes(clampedPrice) : "—"}
          </span>
          <span className="text-[10.5px] font-bold text-sx-green-text block">KES 0 buyer fee</span>
        </div>

        <div className="p-3.5 rounded-xl bg-sx-canvas border border-sx-border space-y-1">
          <span className="text-[11px] font-semibold text-sx-muted block">
            {feePercent}% Service Fee
          </span>
          <span className="text-lg font-extrabold font-mono text-sx-ink block">
            {isValid ? kes(fee) : "—"}
          </span>
          <span className="text-[10.5px] text-sx-muted block">
            {feePercent <= 0
              ? "No seller fee"
              : isValid && fee === getCommissionCap(feePercent)
              ? `Capped at ${kes(getCommissionCap(feePercent))}`
              : isValid && fee === 50
              ? "Minimum fee KES 50"
              : "Deducted from seller"}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-sx-green-tint/70 border border-sx-green-border space-y-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-green-text">
            <Wallet className="w-3 h-3" />
            <span>On Confirm (80%)</span>
          </span>
          <span className="text-lg font-extrabold font-mono text-sx-green-text block">
            {isValid ? kes(upfront80) : "—"}
          </span>
          <span className="text-[10.5px] text-sx-ink-soft block">Available balance</span>
        </div>

        <div className="p-3.5 rounded-xl bg-sx-amber-tint/70 border border-sx-amber-border space-y-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-amber-text">
            <Lock className="w-3 h-3" />
            <span>Held 7 Days (20%)</span>
          </span>
          <span className="text-lg font-extrabold font-mono text-sx-amber-text block">
            {isValid ? kes(held20) : "—"}
          </span>
          <span className="text-[10.5px] text-sx-ink-soft block">Recovery protection</span>
        </div>
      </div>

      {/* Footer CTA */}
      <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-sx-border text-xs">
        <span className="inline-flex items-center gap-1.5 text-sx-muted">
          <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
          <span>
            Seller total net payout:{" "}
            <strong className="text-sx-ink font-mono">{isValid ? kes(sellerTotal) : "—"}</strong>
          </span>
        </span>
        <Link href={`/seller/create-listing${isValid ? `?price=${clampedPrice}` : ""}`}>
          <Button variant="primary" size="sm" className="w-full sm:w-auto">
            <span>List Squad at {isValid ? kes(clampedPrice) : "Your Price"}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </Link>
      </div>
    </div>
  );
}
