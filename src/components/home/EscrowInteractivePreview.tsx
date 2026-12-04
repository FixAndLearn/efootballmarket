"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { calculateEscrowCommission } from "@/lib/utils/commission";
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from "lucide-react";

interface EscrowStepSpec {
  num: string;
  step: string;
  shortDesc: string;
  windowLabel: string;
  statusPill: string;
  orderRoomTitle: string;
  checks: string[];
}

const ESCROW_STEPS: EscrowStepSpec[] = [
  {
    num: "01",
    step: "Pay Till 1572931",
    shortDesc: "KES 0 extra buyer fee. Funds lock on the platform.",
    windowLabel: "Instant M-Pesa Till Hold",
    statusPill: "ESCROW LOCKED",
    orderRoomTitle: "Funds secured in Till 1572931 before credentials are shared",
    checks: [
      "Buyer pays exact listing price — KES 0 extra surcharge",
      "Listing locks exclusively for your order so nobody else buys it",
      "Seller cannot withdraw held funds before delivery confirmation",
    ],
  },
  {
    num: "02",
    step: "12h Seller Delivery",
    shortDesc: "Logins & OTP delivered inside encrypted Order Room.",
    windowLabel: "12-Hour Delivery Clock",
    statusPill: "DELIVERY IN ORDER ROOM",
    orderRoomTitle: "Seller submits Konami ID, password & my.konami.net OTP privately",
    checks: [
      "Credentials are shared strictly inside the private encrypted Order Room",
      "Never accept off-platform WhatsApp/Telegram credential swaps without an order",
      "Full auto-refund eligibility if seller fails to deliver within 12 hours",
    ],
  },
  {
    num: "03",
    step: "24h Login Check",
    shortDesc: "Verify squad & Link Data = Not Linked, then rebind email.",
    windowLabel: "24-Hour Inspection Window",
    statusPill: "BUYER INSPECTING",
    orderRoomTitle: "Log in on your device and run the 3-point handover audit",
    checks: [
      "Confirm OVR, Epics, Coins & key players match the published screenshots",
      "Verify eFootball Settings -> Link Data shows Google Play / Game Center = Not Linked",
      "Change email & password at my.konami.net before releasing funds",
    ],
  },
  {
    num: "04",
    step: "Release or Refund",
    shortDesc: "Confirm to pay seller (80/20 split), or tap Open Dispute.",
    windowLabel: "7-Day Recall Guardrail",
    statusPill: "80% PAID · 20% HELD 7D",
    orderRoomTitle: "Release payout cleanly or freeze 100% of funds in one tap",
    checks: [
      "Confirming releases 80% of seller's net share immediately",
      "Remaining 20% stays held 7 days against post-sale Konami ID recovery",
      "Tap Open Dispute during inspection to freeze 100% of funds for review",
    ],
  },
];

const SIM_PRESETS = [1100, 3500, 5300, 15000];

export function EscrowInteractivePreview() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [priceInput, setPriceInput] = useState("3500");

  const activeStep = ESCROW_STEPS[activeIdx] || ESCROW_STEPS[0];

  const breakdown = useMemo(() => {
    const raw = Math.round(Number(priceInput) || 0);
    const price = Math.max(100, Math.min(500_000, raw || 100));
    const sellerFee = calculateEscrowCommission(price);
    const sellerNet = Math.max(0, price - sellerFee);
    const upfront80 = Math.round(sellerNet * 0.8);
    const held20 = sellerNet - upfront80;
    return { price, sellerFee, sellerNet, upfront80, held20 };
  }, [priceInput]);

  const kes = (n: number) => `KES ${n.toLocaleString("en-KE")}`;

  return (
    <div className="space-y-4">
      {/* Clickable 4-Step Selector */}
      <div
        role="group"
        aria-label="Inspect escrow checkout stages"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {ESCROW_STEPS.map((item, idx) => {
          const isSelected = idx === activeIdx;
          return (
            <button
              key={item.num}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setActiveIdx(idx)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-1 flex flex-col items-stretch ${
                isSelected
                  ? "bg-sx-canvas border-sx-green-border shadow-raised ring-1 ring-sx-green-border/50"
                  : "bg-sx-canvas hover:bg-sx-stone/40 border-sx-border"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono font-bold text-sx-green-text">
                  STEP {item.num}
                </span>
                {isSelected && (
                  <span className="w-2 h-2 rounded-full bg-sx-green" aria-hidden="true" />
                )}
              </span>
              <span className="block text-sm font-bold text-sx-ink font-display">
                {item.step}
              </span>
              <span className="block text-xs text-sx-muted leading-relaxed">
                {item.shortDesc}
              </span>
            </button>
          );
        })}
      </div>

      {/* Live Interactive Order Room & Fee Simulator Card */}
      <div className="rounded-2xl bg-sx-canvas border border-sx-border p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Selected Stage Order Room Guardrails */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-[10.5px] font-mono font-bold text-sx-green-text">
              <Lock className="w-3 h-3 shrink-0" />
              <span>{activeStep.statusPill}</span>
            </span>
            <span className="text-[11px] font-mono font-semibold text-sx-muted">
              {activeStep.windowLabel}
            </span>
          </div>

          <h3 className="text-sm sm:text-base font-bold text-sx-ink font-display">
            Step {activeStep.num}: {activeStep.orderRoomTitle}
          </h3>

          <ul className="space-y-2">
            {activeStep.checks.map((line) => (
              <li
                key={line}
                className="flex items-start gap-2 text-xs text-sx-ink-soft leading-relaxed"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-sx-green-text shrink-0 mt-0.5" />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          {/* Compact Two-Sided Protection Summary */}
          <div className="pt-3 border-t border-sx-border/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border space-y-1">
              <span className="text-[11px] font-bold text-sx-ink block">
                For Buyers
              </span>
              <p className="text-[11px] text-sx-muted leading-relaxed">
                KES 0 extra fee · 24h to verify OVR, Epics &amp; Link Data before payout releases.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border space-y-1">
              <span className="text-[11px] font-bold text-sx-ink block">
                For Sellers
              </span>
              <p className="text-[11px] text-sx-muted leading-relaxed">
                Deliver only after Till 1572931 lock · 80% paid on confirm, 20% 7-day recall hold.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Real-Math Fee & Escrow Hold Simulator */}
        <div className="lg:col-span-5 rounded-xl bg-sx-subtle border border-sx-border p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="home-escrow-sim-input"
              className="text-xs font-bold text-sx-ink font-display inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Test Escrow Breakdown</span>
            </label>
            <Link
              href="/pricing"
              className="text-[11px] font-semibold text-sx-green-text hover:underline inline-flex items-center gap-0.5"
            >
              <span>Fee Rules</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative flex-1 min-w-[120px]">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-bold text-sx-muted pointer-events-none">
                KES
              </span>
              <input
                id="home-escrow-sim-input"
                type="number"
                min={100}
                max={500000}
                step={50}
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                aria-label="Test squad price in KES"
                className="w-full h-9 pl-11 pr-2.5 rounded-lg bg-sx-canvas border border-sx-border text-xs font-mono font-bold text-sx-ink focus:outline-none focus:border-sx-green"
              />
            </div>

            {SIM_PRESETS.map((preset) => {
              const active = Number(priceInput) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPriceInput(String(preset))}
                  className={`h-9 px-2.5 rounded-lg border text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-sx-green border-sx-green text-white"
                      : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                  }`}
                >
                  {preset >= 1000 ? `${(preset / 1000).toFixed(preset % 1000 === 0 ? 0 : 1)}K` : preset}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-1 text-xs border-t border-sx-border/70">
            <div className="flex items-center justify-between">
              <span className="text-sx-muted">Buyer pays via Till 1572931</span>
              <span className="font-mono font-extrabold text-sx-ink">
                {kes(breakdown.price)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sx-muted">Buyer checkout fee</span>
              <span className="font-mono font-bold text-sx-green-text">KES 0</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sx-muted">Seller 80% on confirm</span>
              <span className="font-mono font-semibold text-sx-ink">
                {kes(breakdown.upfront80)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sx-muted">Seller 20% 7-day recall hold</span>
              <span className="font-mono font-semibold text-sx-amber-text">
                {kes(breakdown.held20)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-sx-muted">
                Platform fee (5%, min 50 / cap 500)
              </span>
              <span className="font-mono text-sx-muted">
                {kes(breakdown.sellerFee)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
