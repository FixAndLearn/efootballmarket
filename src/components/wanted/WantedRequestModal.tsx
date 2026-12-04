"use client";

import React, { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Platform, Playstyle } from "@/types/database";
import { MAX_WANTED_BUDGET_KES, MIN_WANTED_BUDGET_KES } from "@/lib/wanted/budget";
import { CheckCircle2, Target, X } from "lucide-react";

interface WantedRequestModalProps {
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  submitSuccess: boolean;
  formError: string;
  buyerName: string;
  onChangeBuyerName: (v: string) => void;
  buyerPhone: string;
  onChangeBuyerPhone: (v: string) => void;
  reqTitle: string;
  onChangeReqTitle: (v: string) => void;
  reqPlatform: Platform;
  onChangeReqPlatform: (v: Platform) => void;
  reqPlaystyle: Playstyle;
  onChangeReqPlaystyle: (v: Playstyle) => void;
  reqMinOvr: string;
  onChangeReqMinOvr: (v: string) => void;
  reqBudget: string;
  onChangeReqBudget: (v: string) => void;
  reqKeyPlayers: string;
  onChangeReqKeyPlayers: (v: string) => void;
  reqDescription: string;
  onChangeReqDescription: (v: string) => void;
  submitting: boolean;
}

export function WantedRequestModal({
  onClose,
  onSubmit,
  submitSuccess,
  formError,
  buyerName,
  onChangeBuyerName,
  buyerPhone,
  onChangeBuyerPhone,
  reqTitle,
  onChangeReqTitle,
  reqPlatform,
  onChangeReqPlatform,
  reqPlaystyle,
  onChangeReqPlaystyle,
  reqMinOvr,
  onChangeReqMinOvr,
  reqBudget,
  onChangeReqBudget,
  reqKeyPlayers,
  onChangeReqKeyPlayers,
  reqDescription,
  onChangeReqDescription,
  submitting,
}: WantedRequestModalProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Post Desired Account Request"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-sx-canvas border border-sx-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="p-6 border-b border-sx-border bg-sx-stone flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sx-amber-tint text-sx-amber-text flex items-center justify-center">
              <Target className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-sx-ink">Post Desired Account Request</h3>
              <p className="text-xs text-sx-muted">Kenyan sellers will pitch matching squads to you.</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close squad request modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-sx-muted hover:text-sx-ink hover:bg-sx-stone"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-6 overflow-y-auto space-y-4">
          {submitSuccess ? (
            <div className="p-4 rounded-2xl bg-sx-green-tint border border-emerald-500 text-sx-green-text text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 mx-auto text-sx-green-text" />
              <h4 className="text-sm font-bold">Request Posted Live!</h4>
              <p className="text-xs">Sellers can now reach out with matching eFootball accounts.</p>
            </div>
          ) : (
            <>
              {formError && (
                <div className="p-3 rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Your Name / Nickname"
                  placeholder="e.g. Brian O."
                  value={buyerName}
                  onChange={(e) => onChangeBuyerName(e.target.value)}
                  required
                />
                <Input
                  label="Your Phone / WhatsApp"
                  placeholder="e.g. +254 712 345 678"
                  value={buyerPhone}
                  onChange={(e) => onChangeBuyerPhone(e.target.value)}
                  required
                />
              </div>

              <Input
                label="Request Title"
                placeholder="e.g. Looking for 3200+ OVR with Blitz Curler Son + Vieira"
                value={reqTitle}
                onChange={(e) => onChangeReqTitle(e.target.value)}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-sx-ink-soft mb-1">Platform</label>
                  <select
                    value={reqPlatform}
                    onChange={(e) => onChangeReqPlatform(e.target.value as Platform)}
                    className="w-full bg-sx-stone border border-sx-border rounded-lg px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
                  >
                    <option value="android">Android</option>
                    <option value="ios">iOS (Apple)</option>
                    <option value="pc_steam">Steam / PC</option>
                    <option value="playstation_5">PlayStation</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-sx-ink-soft mb-1">Playstyle</label>
                  <select
                    value={reqPlaystyle}
                    onChange={(e) => onChangeReqPlaystyle(e.target.value as Playstyle)}
                    className="w-full bg-sx-stone border border-sx-border rounded-lg px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
                  >
                    <option value="quick_counter">Quick Counter</option>
                    <option value="possession">Possession</option>
                    <option value="long_ball_counter">Long Ball Counter</option>
                    <option value="out_wide">Out Wide</option>
                  </select>
                </div>

                <Input
                  label="Min OVR Rating"
                  type="number"
                  placeholder="e.g. 3150"
                  value={reqMinOvr}
                  onChange={(e) => onChangeReqMinOvr(e.target.value)}
                />
              </div>

              <Input
                label="Maximum Cash Budget (KES)"
                type="number"
                min={MIN_WANTED_BUDGET_KES}
                max={MAX_WANTED_BUDGET_KES}
                step={1}
                placeholder="e.g. 3500"
                value={reqBudget}
                onChange={(e) => onChangeReqBudget(e.target.value)}
                required
              />

              <Input
                label="Key Epics / Players Wanted (Comma separated)"
                placeholder="e.g. Blitz Curler Son, 105 Messi, Vieira, Gullit"
                value={reqKeyPlayers}
                onChange={(e) => onChangeReqKeyPlayers(e.target.value)}
              />

              <div>
                <label className="block text-xs font-medium text-sx-ink-soft mb-1">Specific Requirements</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Prefer clean email link with at least 500 spare coins. Ready to buy today."
                  value={reqDescription}
                  onChange={(e) => onChangeReqDescription(e.target.value)}
                  className="w-full bg-sx-stone border border-sx-border rounded-lg p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
                />
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="gold"
                  size="lg"
                  className="w-full font-bold"
                  isLoading={submitting}
                >
                  Publish Wanted Request
                </Button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
