"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  KeyRound,
  Layers,
  Lock,
  PlayCircle,
  ShieldCheck,
  Smartphone,
} from "lucide-react";

interface KonamiIdExplainerVideoProps {
  compact?: boolean;
}

const WALKTHROUGH_STEPS = [
  {
    step: "01",
    title: "Pay M-Pesa Till 1572931 (Funds Locked)",
    badge: "Buyer Protection Active",
    icon: Smartphone,
    headline: "Zero buyer fees. Money stays held on eFootballMarket, never sent straight to seller.",
    points: [
      "Complete STK Push or Buy Goods Till 1572931 inside checkout (/pay/[id]).",
      "Once Safaricom verifies receipt, the squad locks automatically and seller receives a 12-hour handover deadline.",
      "Never send deposits outside checkout — off-platform deals cannot be protected.",
    ],
  },
  {
    step: "02",
    title: "Seller Delivers Logins & Email OTP (12h SLA)",
    badge: "AES-256-GCM Encrypted Vault",
    icon: KeyRound,
    headline: "Logins stay inside your private Order Room, while the 6-digit Konami OTP arrives in Order Chat.",
    points: [
      "Open your Order Room and tap Reveal Encrypted Credentials.",
      "Your 24-hour buyer inspection timer starts only after the seller submits login details.",
      "Keep screen recording on from Title Screen -> Data Transfer before your first login.",
    ],
  },
  {
    step: "03",
    title: "Verify Clean Konami ID (Link Data = Not Linked)",
    badge: "Mandatory In-Game Check",
    icon: ShieldCheck,
    headline: "Check permanent OVR cards and ensure Google Play & Apple Game Center are both unlinked.",
    points: [
      "In eFootball: Extras -> Support -> Link Data: both Google Play & Apple ID MUST read Not Linked.",
      "Verify listed Epics, Big Time cards, Booster Managers, and native-OS eFootball Coins.",
      "If any link remains attached or key Epics are missing, tap Open Dispute before confirming.",
    ],
  },
  {
    step: "04",
    title: "Rebind Email at my.konami.net & Release (80/20 Split)",
    badge: "7-Day Recovery Hold",
    icon: Lock,
    headline: "Move the Konami ID to your own email first, then tap Confirm & Release.",
    points: [
      "Sign in at my.konami.net, request the email-change OTP from seller in Order Chat, and bind your email + new password.",
      "After you confirm, seller receives 80% immediately while 20% stays held for 7 more days against account recovery.",
      "Save every confirmation email from Konami inside your records.",
    ],
  },
];

export function KonamiIdExplainerVideo({ compact = false }: KonamiIdExplainerVideoProps) {
  const [viewMode, setViewMode] = useState<"clip" | "steps">("clip");
  const [activeIdx, setActiveIdx] = useState(0);
  const current = WALKTHROUGH_STEPS[activeIdx];
  const StepIcon = current.icon;

  return (
    <div className="rounded-2xl border border-sx-border bg-sx-stone overflow-hidden shadow-raised">
      <div className="px-4 sm:px-5 py-3.5 border-b border-sx-border bg-sx-canvas flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <PlayCircle className="w-4 h-4 text-sx-green-text shrink-0" />
          <span className="text-xs sm:text-sm font-bold text-sx-ink font-display">
            Walkthrough: Safe Konami ID Exchange
          </span>
        </div>

        <div className="flex items-center gap-1.5 bg-sx-subtle p-1 rounded-xl border border-sx-border">
          <button
            type="button"
            onClick={() => setViewMode("clip")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
              viewMode === "clip"
                ? "bg-sx-canvas text-sx-ink shadow-sm border border-sx-border"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            <Film className="w-3.5 h-3.5 text-sx-green-text" />
            <span>Animated Loop</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("steps")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
              viewMode === "steps"
                ? "bg-sx-canvas text-sx-ink shadow-sm border border-sx-border"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-sx-green-text" />
            <span>Interactive Steps</span>
          </button>
        </div>
      </div>

      {viewMode === "clip" ? (
        <div className="bg-[#070B11]">
          <div className="relative aspect-video w-full overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/videos/konami-id-escrow-guide.webp"
              alt="5-step Konami ID escrow guide covering M-Pesa Till 1572931 custody, Order Vault delivery, Link Data = Not Linked check, my.konami.net email rebinding, and 80/20 7-day recovery hold"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="px-4 py-2.5 bg-[#0B111B] border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
            <span>Auto-playing 5-slide escrow guide · Need to read at your own pace?</span>
            <button
              type="button"
              onClick={() => setViewMode("steps")}
              className="font-bold text-emerald-400 hover:text-emerald-300 underline cursor-pointer"
            >
              Switch to Interactive Steps &rarr;
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Step Selector Pills */}
          <div
            role="tablist"
            aria-label="Konami ID transfer steps"
            className="grid grid-cols-2 sm:grid-cols-4 border-b border-sx-border bg-sx-subtle divide-y sm:divide-y-0 sm:divide-x divide-sx-border"
          >
            {WALKTHROUGH_STEPS.map((item, idx) => {
              const active = idx === activeIdx;
              return (
                <button
                  key={item.step}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveIdx(idx)}
                  className={`px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-sx-canvas text-sx-ink border-b-2 border-b-sx-green"
                      : "text-sx-muted hover:text-sx-ink hover:bg-sx-stone/70"
                  }`}
                >
                  <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-sx-green-text">
                    Step {item.step}
                  </span>
                  <span className="block text-xs font-bold truncate mt-0.5">{item.title.split(" (")[0]}</span>
                </button>
              );
            })}
          </div>

          {/* Rich Dark Visual Stage Using Valid Poster Asset */}
          <div
            className="relative w-full bg-[#090d13] text-white bg-cover bg-center p-5 sm:p-8 flex flex-col justify-between min-h-[260px] sm:min-h-[300px]"
            style={{
              backgroundImage:
                "linear-gradient(135deg, rgba(9,13,19,0.92), rgba(9,13,19,0.84)), url('/videos/konami-id-escrow-poster.jpg')",
            }}
          >
            <div className="space-y-4 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-bold text-emerald-300">
                  <StepIcon className="w-3.5 h-3.5" />
                  <span>{current.badge}</span>
                </span>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg sm:text-xl font-extrabold font-display tracking-tight text-white">
                  {current.step}. {current.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                  {current.headline}
                </p>
              </div>

              <ul className="space-y-2 pt-1">
                {current.points.map((pt, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-slate-100 leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-between gap-3 pt-6 mt-4 border-t border-white/15">
              <div className="flex items-center gap-1.5">
                {WALKTHROUGH_STEPS.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Jump to step ${idx + 1}`}
                    onClick={() => setActiveIdx(idx)}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === activeIdx ? "w-6 bg-emerald-400" : "w-2 bg-white/30 hover:bg-white/60"
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveIdx((prev) => Math.max(0, prev - 1))}
                  disabled={activeIdx === 0}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIdx((prev) => (prev + 1) % WALKTHROUGH_STEPS.length)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  <span>{activeIdx === WALKTHROUGH_STEPS.length - 1 ? "Restart" : "Next Step"}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {!compact && (
        <div className="px-4 sm:px-5 py-3 bg-sx-subtle border-t border-sx-border flex flex-wrap items-center justify-between gap-2 text-xs text-sx-muted">
          <span>
            Covers M-Pesa Till <strong className="text-sx-ink font-mono">1572931</strong> custody, Order Vault delivery,{" "}
            <strong className="text-sx-ink">Extras &rarr; Support &rarr; Link Data</strong> check, and{" "}
            <strong className="text-sx-ink font-mono">my.konami.net</strong> 2FA handover.
          </span>
        </div>
      )}
    </div>
  );
}
