"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";

const RED_FLAGS = [
  {
    id: "personal_mpesa",
    label: "Seller refuses checkout and asks you to send M-Pesa directly to their 07.../01... line",
  },
  {
    id: "fake_group_admin",
    label: "A WhatsApp/Facebook group admin was added inside a 3-way chat with zero link to efootballmarket.co.ke",
  },
  {
    id: "no_link_data_proof",
    label: "Seller avoids showing Extras -> Support -> Link Data screen (Google Play & Apple = Not Linked)",
  },
  {
    id: "loan_ovr_inflation",
    label: "High Collective Strength (OVR) screenshot uses temporary My League loan cards instead of permanent Epics",
  },
  {
    id: "too_cheap_rush",
    label: "Price is far below market rate and seller pressures you to pay in 5 minutes before someone else buys",
  },
];

export function PreTradeRedFlagChecklist() {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const flaggedCount = Object.values(checked).filter(Boolean).length;

  const toggle = (id: string) => {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="store-panel rounded-2xl p-6 sm:p-7 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-sx-border pb-4">
        <div>
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-sx-amber-text">
            Interactive Risk Check
          </span>
          <h2 className="text-lg font-bold text-sx-ink font-display mt-0.5">
            5 Red Flags Before You Send Any Shilling
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Tick any warning sign you notice in the seller&apos;s chat or listing.
          </p>
        </div>

        <div
          className={`px-3 py-1.5 rounded-full border text-xs font-bold shrink-0 ${
            flaggedCount > 0
              ? "bg-sx-red-tint border-sx-red-border text-sx-red-text"
              : "bg-sx-green-tint border-sx-green-border text-sx-green-text"
          }`}
        >
          {flaggedCount === 0
            ? "0 red flags ticked"
            : `${flaggedCount} red flag${flaggedCount === 1 ? "" : "s"} spotted`}
        </div>
      </div>

      <div className="space-y-2.5">
        {RED_FLAGS.map((flag) => {
          const isChecked = Boolean(checked[flag.id]);
          return (
            <label
              key={flag.id}
              className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                isChecked
                  ? "bg-sx-red-tint/70 border-sx-red-border text-sx-ink"
                  : "bg-sx-subtle border-sx-border hover:border-sx-border-strong text-sx-ink-soft"
              }`}
            >
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggle(flag.id)}
                className="mt-0.5 h-4 w-4 accent-red-600 shrink-0"
              />
              <span className="text-xs leading-relaxed">{flag.label}</span>
            </label>
          );
        })}
      </div>

      {flaggedCount > 0 ? (
        <div
          role="alert"
          className="p-4 rounded-xl bg-sx-red-tint border border-sx-red-border flex items-start gap-2.5 text-xs text-sx-red-text"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Stop and do not send direct M-Pesa.</strong> Insist on placing the order from a published listing on{" "}
            <span className="font-mono font-bold">efootballmarket.co.ke</span> and paying through checkout (Till 1572931), or walk away.
          </p>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border flex items-center gap-2 text-xs text-sx-muted">
          <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
          <span>
            Even with zero red flags, only orders placed on a published listing and paid via checkout receive 24-hour login inspection protection.
          </span>
        </div>
      )}
    </div>
  );
}
