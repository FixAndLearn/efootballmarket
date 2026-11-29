"use client";

import React, { useState } from "react";
import Link from "next/link";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Facebook,
  Instagram,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { isStandaloneDocPath } from "@/components/legal/StandaloneDocLayout";
import { PolicyIcon } from "@/components/legal/PolicyIcon";
import { PolicyQuickReaderModal } from "@/components/legal/PolicyQuickReaderModal";
import { SITE_POLICIES } from "@/lib/policies/catalog";

export function Footer() {
  const pathname = usePathname();
  const [previewPolicyId, setPreviewPolicyId] = useState<string | null>(null);

  if (isStandaloneDocPath(pathname)) {
    return null;
  }

  return (
    <footer
      role="contentinfo"
      aria-label="Site Footer"
      className="w-full border-t border-sx-border bg-sx-stone text-sx-muted text-xs mt-auto pt-12 pb-24 md:pb-12"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Top Marketplace, Services & Support Columns */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-8">
          <div className="col-span-2 sm:col-span-1 space-y-3">
            <Logo clickable={true} size="sm" />
            <p className="text-xs text-sx-muted leading-relaxed max-w-xs">
              Kenyan eFootball squad marketplace and tournaments hub. Marketplace checkout payments to Buy Goods Till <strong className="text-sx-ink">1572931</strong> are held during your 24-hour login check, then 20% of the seller&apos;s payout stays held for 7 days against account recovery.
            </p>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sx-ink">
              Marketplace
            </h3>
            <ul className="space-y-2">
              <li>
                <Link href="/browse" className="hover:text-sx-ink transition-colors">
                  Browse Squad Listings
                </Link>
              </li>
              <li>
                <Link href="/browse?minStrength=3150" className="hover:text-sx-ink transition-colors">
                  Double-Booster Epics
                </Link>
              </li>
              <li>
                <Link href="/seller/create-listing" className="hover:text-sx-ink transition-colors">
                  Sell Your Squad
                </Link>
              </li>
              <li>
                <Link href="/news" className="hover:text-sx-ink transition-colors">
                  eFootball Guides &amp; Meta
                </Link>
              </li>
              <li>
                <Link href="/compare" className="hover:text-sx-ink transition-colors">
                  Compare Squads
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sx-ink">
              Our Services
            </h3>
            <ul className="space-y-2">
              <li>
                <Link href="/wanted" className="hover:text-sx-ink transition-colors">
                  Custom Squad Sourcing
                </Link>
              </li>
              <li>
                <Link href="/browse?swap=1" className="hover:text-sx-ink transition-colors">
                  Squads Open to Swaps
                </Link>
              </li>
              <li>
                <Link href="/tournaments" className="hover:text-sx-ink transition-colors">
                  1v1 &amp; Clan Cup Hosting
                </Link>
              </li>
              <li>
                <Link href="/scammer-check" className="hover:text-sx-ink transition-colors">
                  Trader Phone Check
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sx-ink">
              Support Desk
            </h3>
            <ul className="space-y-2">
              <li>
                <Link href="/contact" className="hover:text-sx-ink transition-colors">
                  Book Direct Services
                </Link>
              </li>
              <li>
                <Link href="/about" className="hover:text-sx-ink transition-colors">
                  About eFootballMarket
                </Link>
              </li>
              <li>
                <a
                  href="https://wa.me/254105472373"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Chat with eFootballMarket support on WhatsApp"
                  title="Chat with eFootballMarket support on WhatsApp"
                  className="inline-flex items-center gap-1.5 hover:text-sx-ink transition-colors"
                >
                  <WhatsAppIcon className="w-3.5 h-3.5" />
                  <span>WhatsApp Support</span>
                  <span className="sr-only">(opens a chat, number not shown)</span>
                </a>
              </li>
              <li>
                <a
                  href="mailto:support@efootballmarket.co.ke"
                  className="hover:text-sx-ink transition-colors"
                >
                  support@efootballmarket.co.ke
                </a>
              </li>
              <li>
                <a
                  href="https://whatsapp.com/channel/0029VbE0fut1yT2AtW2Fr50h"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-sx-ink transition-colors font-semibold text-sx-green-text"
                >
                  <WhatsAppIcon className="w-3.5 h-3.5" />
                  <span>Join our WhatsApp Channel</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Elaborated Trust, Escrow & Policies Directory */}
        <section
          aria-labelledby="footer-policies-heading"
          className="pt-8 border-t border-sx-border space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sx-green-text">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Trust, Protection &amp; Policies</span>
              </div>
              <h3
                id="footer-policies-heading"
                className="text-sm sm:text-base font-extrabold font-display text-sx-ink"
              >
                Every escrow rule, fee schedule &amp; buyer guarantee — clearly explained
              </h3>
              <p className="text-xs text-sx-muted leading-relaxed">
                Tap any policy to open it freely right here, inspect the 4 key takeaways with <strong>Quick Read</strong>, or choose <strong>Open Tab</strong> to keep it in a separate reference tab.
              </p>
            </div>

            <Link
              href="/policies"
              className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3.5 py-2 rounded-full bg-sx-canvas hover:bg-sx-elevated border border-sx-border text-xs font-bold text-sx-ink transition-colors whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5 text-sx-green-text" aria-hidden="true" />
              <span>Policy Hub (All 7)</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {SITE_POLICIES.map((policy) => (
              <div
                key={policy.id}
                className="rounded-2xl bg-sx-canvas border border-sx-border hover:border-sx-green-border p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sx-green-text">
                      <PolicyIcon name={policy.icon} className="w-3.5 h-3.5 shrink-0" />
                      <span>{policy.category}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-sx-subtle border border-sx-border text-[10px] font-semibold text-sx-ink-soft whitespace-nowrap">
                      {policy.highlight}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-sm font-bold font-display text-sx-ink">
                      <Link
                        href={policy.href}
                        className="hover:text-sx-green-text transition-colors"
                      >
                        {policy.title}
                      </Link>
                    </h4>
                    <p className="text-[11.5px] text-sx-muted leading-relaxed">
                      {policy.summary}
                    </p>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-sx-border flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Link
                      href={policy.href}
                      className="inline-flex items-center gap-1 text-xs font-bold text-sx-green-text hover:underline"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                    <span className="text-sx-border select-none">·</span>
                    <button
                      type="button"
                      onClick={() => setPreviewPolicyId(policy.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-ink-soft hover:text-sx-ink cursor-pointer"
                    >
                      <BookOpen className="w-3 h-3 text-sx-muted" aria-hidden="true" />
                      <span>Quick Read</span>
                    </button>
                  </div>

                  <Link
                    href={policy.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open ${policy.title} in a new browser tab`}
                    aria-label={`Open Tab: ${policy.title}`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-sx-subtle hover:bg-sx-elevated border border-sx-border text-[10.5px] font-semibold text-sx-ink transition-colors whitespace-nowrap"
                  >
                    <span>Open Tab</span>
                    <ArrowUpRight className="w-3 h-3 text-sx-green-text" />
                  </Link>
                </div>
              </div>
            ))}

            {/* 8th Grid Card: Unified Policy Hub & Scammer Check */}
            <div className="rounded-2xl bg-sx-subtle border border-sx-border p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sx-green-text">
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>All-in-One Hub</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sx-canvas border border-sx-border text-[10px] font-semibold text-sx-ink-soft">
                    7 Rules + Tools
                  </span>
                </div>

                <div className="space-y-1">
                  <h4 className="text-sm font-bold font-display text-sx-ink">
                    <Link
                      href="/policies"
                      className="hover:text-sx-green-text transition-colors"
                    >
                      Full Policy Center &amp; Order Flow
                    </Link>
                  </h4>
                  <p className="text-[11.5px] text-sx-muted leading-relaxed">
                    Compare all 7 rules side by side, trace how Till 1572931 protects each order stage, or check a trader&apos;s 07.../01... phone number.
                  </p>
                </div>
              </div>

              <div className="pt-2.5 border-t border-sx-border flex items-center justify-between gap-2">
                <Link
                  href="/policies"
                  className="inline-flex items-center gap-1 text-xs font-bold text-sx-green-text hover:underline"
                >
                  <span>Explore Hub</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
                <Link
                  href="/scammer-check"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-canvas hover:bg-sx-elevated border border-sx-border text-[10.5px] font-semibold text-sx-ink transition-colors"
                >
                  <span>Scammer Check</span>
                  <ArrowRight className="w-3 h-3 text-sx-green-text" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <div className="pt-6 border-t border-sx-border flex justify-center sm:justify-end">
          <nav aria-label="Social media" className="flex items-center gap-3">
            <a
              href="https://www.instagram.com/efootballmarket22/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              title="Instagram"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-sx-border text-sx-ink hover:bg-sx-elevated transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sx-ink"
            >
              <Instagram aria-hidden="true" className="h-5 w-5" />
            </a>
            <a
              href="https://www.facebook.com/share/19TpFCMA3n/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Facebook"
              title="Facebook"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-sx-border text-sx-ink hover:bg-sx-elevated transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sx-ink"
            >
              <Facebook aria-hidden="true" className="h-5 w-5" />
            </a>
            <a
              href="https://x.com/efootballmarkt"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="X"
              title="X"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-sx-border text-sx-ink hover:bg-sx-elevated transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sx-ink"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.635 7.584H.478l8.6-9.831L.7 1.153h7.593l5.243 6.932zM17.61 20.655h2.039L7.486 3.208H5.298z" />
              </svg>
            </a>
          </nav>
        </div>

        <div className="pt-6 border-t border-sx-border flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-sx-muted text-center sm:text-left">
          <p>&copy; {new Date().getFullYear()} eFootballMarket Kenya (Nairobi, Kenya). All Rights Reserved.</p>
          <p className="max-w-xl">
            Independent marketplace operated by eFootballMarket Kenya. Not affiliated with Konami Digital Entertainment Co., Ltd. or Safaricom PLC.
          </p>
        </div>
      </div>

      <PolicyQuickReaderModal
        policyId={previewPolicyId}
        onSelectPolicy={setPreviewPolicyId}
        onClose={() => setPreviewPolicyId(null)}
      />
    </footer>
  );
}
