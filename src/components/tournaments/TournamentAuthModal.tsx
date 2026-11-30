"use client";

import React from "react";
import Link from "next/link";
import { formatCurrency } from "@/lib/utils";
import { Tournament } from "@/types/database";
import { Award, Lock, LogIn, ShieldCheck, Swords, UserPlus, X } from "lucide-react";

interface TournamentAuthModalProps {
  selectedTourney: Tournament | null;
  onClose: () => void;
}

export function TournamentAuthModal({
  selectedTourney,
  onClose,
}: TournamentAuthModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
      <div className="w-full max-w-md bg-pitch-surface border border-pitch-border rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        <div className="p-6 border-b border-pitch-border bg-gradient-to-r from-amber-950/60 via-pitch-card to-pitch-surface flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-sx-ink">Community Registration Required</h3>
              <p className="text-xs text-sx-amber-text/90 font-medium">
                Official Tournament Entry Protocol
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-sx-muted hover:text-sx-ink hover:bg-sx-stone transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-sx-ink font-display">
              Only Registered Members Can Join Tournaments
            </h4>
            <p className="text-xs text-sx-ink-soft leading-relaxed">
              A registered community account ties each entry to a player record and payout contact. The tournament desk reviews and arranges any prize payment manually after the final result.
            </p>
          </div>

          <div className="space-y-2.5 p-4 rounded-2xl bg-pitch-card border border-pitch-border/70 text-xs">
            <div className="flex items-start gap-2.5 text-sx-ink-soft">
              <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0 mt-0.5" />
              <div>
                <strong className="text-sx-ink">Fair Play &amp; No Multiple Slots:</strong> One slot per registered community account.
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-sx-ink-soft">
              <Award className="w-4 h-4 text-sx-amber-text shrink-0 mt-0.5" />
              <div>
                <strong className="text-sx-ink">Manual Prize Payout:</strong> A recorded winner triggers a desk alert; a staff member must arrange any M-Pesa prize payment. Timing varies, and the bracket page does not show payout completion.
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-sx-ink-soft">
              <Swords className="w-4 h-4 text-sx-info-text shrink-0 mt-0.5" />
              <div>
                <strong className="text-sx-ink">Live Match Rooms:</strong> Direct access to opponents, bracket updates, and score submission.
              </div>
            </div>
          </div>

          {selectedTourney && (
            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border flex items-center justify-between text-xs">
              <span className="text-sx-muted truncate max-w-[200px]">
                Target: <strong className="text-sx-ink">{selectedTourney.title}</strong>
              </span>
              <span className="text-sx-amber-text font-bold shrink-0">
                Prize: {formatCurrency(selectedTourney.prize_pool_kes, "KES")}
              </span>
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <Link
              href="/register?redirect=/tournaments"
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs shadow-lg shadow-amber-500/20 transition text-center"
            >
              <UserPlus className="w-4 h-4" />
              <span>Create Free Account &amp; Join Tournament</span>
            </Link>

            <Link
              href="/login?redirect=/tournaments"
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-pitch-card hover:bg-sx-stone border border-pitch-border text-sx-ink font-bold text-xs transition text-center"
            >
              <LogIn className="w-4 h-4" />
              <span>Already Have an Account? Log In</span>
            </Link>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 text-xs text-sx-muted hover:text-sx-muted text-center transition"
            >
              Maybe Later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
