import React from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Lock, ShieldAlert, ShieldCheck, Smartphone } from "lucide-react";

interface AuthBenefitsPanelProps {
  mode: "login" | "register";
}

export function AuthBenefitsPanel({ mode }: AuthBenefitsPanelProps) {
  return (
    <aside className="hidden lg:flex flex-col justify-between p-7 rounded-2xl bg-sx-subtle border border-sx-border space-y-6">
      <div className="space-y-3">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-[11px] font-bold text-sx-green-text">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>eFootballMarket Kenya</span>
        </span>
        <h2 className="text-2xl font-extrabold font-display tracking-tight text-sx-ink leading-tight">
          {mode === "login"
            ? "Pick up your orders, listings, and escrow chats right where you left off."
            : "Trade eFootball squads in Kenya with Till 1572931 payment custody."}
        </h2>
        <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
          Orders placed from published listings and paid through checkout receive structured M-Pesa holding and an in-game inspection window shown in the order room.
        </p>
      </div>

      <div className="space-y-3">
        {[
          {
            icon: Smartphone,
            title: "M-Pesa Till 1572931 Custody",
            desc: "Buyers pay KES 0 extra checkout fee. Funds stay held on the platform—never sent directly to a seller before inspection.",
          },
          {
            icon: Clock,
            title: "Clean Konami ID Buyer Check",
            desc: "Verify permanent Epics, native coins, and Link Data = Not Linked in-game before confirming release.",
          },
          {
            icon: Lock,
            title: "7-Day Recovery Hold (80/20 Split)",
            desc: "20% of seller proceeds stay held for 7 days after release to protect against post-sale account recovery.",
          },
          {
            icon: ShieldAlert,
            title: "Scammer Check Lookup & Order Chat",
            desc: "Screen trader phone numbers for free and handle OTP exchanges inside your private Order Room.",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="p-3.5 rounded-xl bg-sx-canvas border border-sx-border flex items-start gap-3"
            >
              <div className="w-8 h-8 rounded-lg bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <h3 className="text-xs font-bold text-sx-ink">{item.title}</h3>
                <p className="text-[11px] text-sx-muted leading-relaxed">{item.desc}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-3 border-t border-sx-border flex items-center justify-between text-[11px] text-sx-muted">
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-sx-green-text" />
          <span>Sign in with Password, 8-Digit Code, or Google</span>
        </span>
        <Link href="/escrow-guarantee" target="_blank" rel="noopener noreferrer" className="font-semibold text-sx-green-text hover:underline">
          Rules ↗
        </Link>
      </div>
    </aside>
  );
}
