"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2, Layers, X } from "lucide-react";
import { SITE_POLICIES, getPolicyById } from "@/lib/policies/catalog";
import { PolicyIcon } from "@/components/legal/PolicyIcon";

interface PolicyQuickReaderModalProps {
  policyId: string | null;
  onSelectPolicy: (id: string) => void;
  onClose: () => void;
}

export function PolicyQuickReaderModal({
  policyId,
  onSelectPolicy,
  onClose,
}: PolicyQuickReaderModalProps) {
  const activePolicy = policyId ? getPolicyById(policyId) : undefined;

  useEffect(() => {
    if (!activePolicy) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activePolicy, onClose]);

  if (!activePolicy) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="policy-quick-reader-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-sx-canvas border border-sx-border shadow-2xl overflow-hidden text-sx-ink"
      >
        {/* Top Modal Header + Switcher */}
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-sx-border bg-sx-subtle space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sx-green-text">
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Policy Quick Reader</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close policy quick reader"
              className="w-8 h-8 inline-flex items-center justify-center rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-sx-ink transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Interactive Switcher Across All 7 Policies */}
          <div
            aria-label="Switch policy preview"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
          >
            {SITE_POLICIES.map((item) => {
              const isSelected = item.id === activePolicy.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPolicy(item.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                      : "bg-sx-canvas border-sx-border text-sx-muted hover:text-sx-ink hover:bg-sx-stone"
                  }`}
                >
                  <PolicyIcon name={item.icon} className="w-3 h-3 shrink-0" />
                  <span>{item.shortTitle}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Elaborated Policy Overview Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-[11px] font-bold text-sx-green-text">
                <PolicyIcon name={activePolicy.icon} className="w-3.5 h-3.5" />
                <span>{activePolicy.category}</span>
              </span>
              <span className="px-2.5 py-1 rounded-full bg-sx-stone border border-sx-border text-[11px] font-semibold text-sx-ink-soft">
                {activePolicy.highlight}
              </span>
              <span className="text-[11px] text-sx-muted font-medium">
                Applies to: {activePolicy.audience}
              </span>
            </div>

            <h2
              id="policy-quick-reader-title"
              className="text-xl sm:text-2xl font-extrabold font-display text-sx-ink"
            >
              {activePolicy.title}
            </h2>
            <p className="text-xs sm:text-sm text-sx-ink-soft leading-relaxed">
              {activePolicy.summary}
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-sx-muted">
              Key Rules Inside This Document
            </h3>
            <ul className="space-y-2">
              {activePolicy.keyPoints.map((point) => (
                <li
                  key={point}
                  className="flex items-start gap-2.5 p-3 rounded-xl bg-sx-subtle border border-sx-border text-xs sm:text-[13px] text-sx-ink-soft leading-relaxed"
                >
                  <CheckCircle2
                    className="w-4 h-4 text-sx-green-text shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Action Footer: Free In-App Open + Explicit Open Tab + Policy Hub */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-sx-border bg-sx-subtle flex flex-wrap items-center justify-between gap-2.5">
          <Link
            href="/policies"
            onClick={onClose}
            className="text-xs font-semibold text-sx-muted hover:text-sx-ink underline"
          >
            Policy Hub (All 7)
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={activePolicy.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-sx-canvas hover:bg-sx-stone border border-sx-border text-xs font-bold text-sx-ink transition-colors"
            >
              <span>Open Tab</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-sx-green-text" />
            </Link>
            <Link
              href={activePolicy.href}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-sx-green hover:bg-sx-green-hover text-xs font-bold text-white transition-colors"
            >
              <span>Open Full Policy</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
