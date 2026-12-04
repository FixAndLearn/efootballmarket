"use client";

import React, { useEffect, useState } from "react";
import { ArrowDownRight, Sparkles, TrendingUp } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import type { FairValueAnalysis } from "@/lib/marketplace/fairValue";

interface FairValueMeterProps {
  ovr: number;
  epics: number;
  coins: number;
  platform: string;
  konamiStatus: string;
  askingPrice: number;
  previousPrice?: number | null;
  onSelectPrice?: (price: number) => void;
  mode?: "seller" | "buyer";
}

export function FairValueMeter({
  ovr,
  epics,
  coins,
  platform,
  konamiStatus,
  askingPrice,
  previousPrice,
  onSelectPrice,
  mode = "seller",
}: FairValueMeterProps) {
  const [analysis, setAnalysis] = useState<FairValueAnalysis | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({
        ovr: String(ovr || 3100),
        epics: String(epics || 0),
        coins: String(coins || 0),
        platform: platform || "android",
        konami: konamiStatus || "unlinked",
        price: String(askingPrice || 0),
      });
      if (previousPrice) qs.set("previousPrice", String(previousPrice));

      fetch(`/api/listings/comps?${qs.toString()}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && typeof data.fairPriceKes === "number") {
            setAnalysis(data);
          }
        })
        .catch(() => {});
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [ovr, epics, coins, platform, konamiStatus, askingPrice, previousPrice]);

  if (!analysis) return null;

  const badgeTone =
    analysis.verdict === "steal"
      ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
      : analysis.verdict === "premium"
        ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
        : "bg-sx-stone border-sx-border text-sx-ink";

  // Position marker across [fastSale * 0.85 .. maxRecommended * 1.15]
  const minTrack = Math.max(100, Math.round(analysis.fastSaleKes * 0.78));
  const maxTrack = Math.max(minTrack + 500, Math.round(analysis.maxRecommendedKes * 1.15));
  const clampedAsk = Math.min(maxTrack, Math.max(minTrack, askingPrice || analysis.fairPriceKes));
  const markerPct = Math.round(((clampedAsk - minTrack) / (maxTrack - minTrack)) * 100);

  return (
    <div className="rounded-xl bg-sx-canvas border border-sx-border p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-sx-green-text shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-sx-ink">
            Fair Value Meter
          </span>
          {analysis.sampleSize > 0 && (
            <span className="text-[11px] text-sx-muted font-mono">
              ({analysis.sampleSize} live comps)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {analysis.priceDropPercent && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-green border border-sx-green text-white text-[10.5px] font-bold">
              <ArrowDownRight className="w-3 h-3" />
              <span>-{analysis.priceDropPercent}% Price Drop</span>
            </span>
          )}
          {askingPrice >= 100 && (
            <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${badgeTone}`}>
              {analysis.verdictLabel}
            </span>
          )}
        </div>
      </div>

      {/* Price Band Track */}
      <div className="space-y-1.5">
        <div className="relative h-2.5 w-full rounded-full bg-sx-stone overflow-hidden">
          <div className="absolute inset-y-0 left-0 w-1/3 bg-emerald-500/35" />
          <div className="absolute inset-y-0 left-1/3 w-1/3 bg-emerald-500/60" />
          <div className="absolute inset-y-0 left-2/3 w-1/3 bg-amber-500/45" />
          {askingPrice >= 100 && (
            <div
              className="absolute top-0 bottom-0 w-1.5 bg-sx-ink rounded-full shadow"
              style={{ left: `calc(${markerPct}% - 3px)` }}
            />
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono text-sx-muted">
          <span>Fast Sale: <strong className="text-sx-green-text">{formatCurrency(analysis.fastSaleKes)}</strong></span>
          <span>Market Fair: <strong className="text-sx-ink">{formatCurrency(analysis.fairPriceKes)}</strong></span>
          <span>Top Ask: <strong className="text-sx-amber-text">{formatCurrency(analysis.maxRecommendedKes)}</strong></span>
        </div>
      </div>

      {/* Epic-efficiency context for both buyers & sellers, plus quick pricing buttons for sellers */}
      {mode === "seller" && onSelectPrice ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onSelectPrice(analysis.fastSaleKes)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sx-green-tint hover:bg-sx-green hover:text-white border border-sx-green-border text-sx-green-text text-[11px] font-bold transition-colors cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>Fast-Sale: {formatCurrency(analysis.fastSaleKes)}</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectPrice(analysis.fairPriceKes)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sx-stone hover:border-sx-green border border-sx-border text-sx-ink text-[11px] font-bold transition-colors cursor-pointer"
          >
            <span>Market Median: {formatCurrency(analysis.fairPriceKes)}</span>
          </button>
          {analysis.kesPerEpic !== null && (
            <span className="text-[11px] font-mono text-sx-muted ml-auto">
              ~KES {analysis.kesPerEpic.toLocaleString("en-KE")}/Epic
              {analysis.marketMedianKesPerEpic
                ? ` vs market ~KES ${analysis.marketMedianKesPerEpic.toLocaleString("en-KE")}/Epic`
                : ""}
            </span>
          )}
        </div>
      ) : analysis.kesPerEpic !== null ? (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-sx-border text-[11px] font-mono text-sx-muted">
          <span>Value efficiency</span>
          <span className="font-semibold text-sx-ink">
            ~KES {analysis.kesPerEpic.toLocaleString("en-KE")}/Epic
            {analysis.marketMedianKesPerEpic
              ? ` (market ~KES ${analysis.marketMedianKesPerEpic.toLocaleString("en-KE")}/Epic)`
              : ""}
          </span>
        </div>
      ) : null}
    </div>
  );
}
