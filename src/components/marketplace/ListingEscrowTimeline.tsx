"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Gamepad2,
  KeyRound,
  ShieldCheck,
  Smartphone,
} from "lucide-react";

interface ListingEscrowTimelineProps {
  priceFormatted: string;
  konamiStatus: string;
}

const FAQ_ITEMS = [
  {
    q: "What if OVR, Epics, or Coins don't match?",
    a: "Do NOT tap Confirm Delivery. Open a dispute right inside your order room within the 24-hour window with a screenshot — Till 1572931 holds your full payment so you get a 100% M-Pesa refund.",
  },
  {
    q: "What if the seller takes longer than 12 hours?",
    a: "Every order starts a strict 12-hour delivery SLA timer. If the seller hasn't placed working credentials in the encrypted vault within 12 hours, the order qualifies for instant cancellation and full refund.",
  },
  {
    q: "Can a seller pull back the account after I pay?",
    a: "We ban Google Play-linked ('Googling') pull-back accounts and guide you step-by-step to swap the Konami ID email to yours + turn on 2FA during your 24-hour check before payout ever leaves escrow.",
  },
];

export function ListingEscrowTimeline({
  priceFormatted,
  konamiStatus,
}: ListingEscrowTimelineProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const steps = [
    {
      num: "01",
      icon: Smartphone,
      title: "Pay Till 1572931",
      detail: `${priceFormatted} · KES 0 fee`,
      tone: "text-sx-green-text bg-sx-green-tint border-sx-green-border",
    },
    {
      num: "02",
      icon: KeyRound,
      title: "Vault Handover",
      detail:
        konamiStatus === "unlinked"
          ? "<12h · Bind your email"
          : "<12h · AES-GCM vault",
      tone: "text-sx-amber-text bg-sx-amber-tint border-sx-amber-border",
    },
    {
      num: "03",
      icon: Gamepad2,
      title: "24h In-Game Check",
      detail: "Verify cards & Zero Google link",
      tone: "text-sx-ink bg-sx-canvas border-sx-border",
    },
    {
      num: "04",
      icon: CheckCircle2,
      title: "Confirm or Refund",
      detail: "100% protected payout",
      tone: "text-sx-green-text bg-sx-green-tint border-sx-green-border",
    },
  ];

  return (
    <div id="escrow" className="scroll-mt-28 p-5 rounded-xl bg-sx-stone border border-sx-border space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
          <h2 className="text-xs font-mono uppercase font-bold text-sx-ink tracking-wider">
            How Your 24h Escrow Works
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-[11px] font-bold text-sx-green-text">
          <Clock className="w-3 h-3" />
          <span>12h Delivery · 24h Inspection</span>
        </span>
      </div>

      {/* 4-Step Progress Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.num}
              className="rounded-xl bg-sx-canvas border border-sx-border p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-lg border ${step.tone}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="text-[10px] font-mono font-bold text-sx-muted">
                  STEP {step.num}
                </span>
              </div>
              <p className="text-xs font-bold text-sx-ink leading-snug">
                {step.title}
              </p>
              <p className="text-[11px] text-sx-muted leading-snug">
                {step.detail}
              </p>
            </div>
          );
        })}
      </div>

      {/* What If Something Goes Wrong? Accordion */}
      <div className="pt-2 border-t border-sx-border space-y-1.5">
        <p className="text-[10px] font-mono uppercase tracking-wider text-sx-muted font-bold">
          What If Something Goes Wrong?
        </p>
        <div className="space-y-1.5">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={item.q}
                className="rounded-lg bg-sx-canvas border border-sx-border overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs font-semibold text-sx-ink hover:bg-sx-subtle transition-colors cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-sx-muted shrink-0 transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="px-3 pb-2.5 text-[11px] text-sx-muted leading-relaxed border-t border-sx-border/60 pt-2">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
