"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { Logo } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { PolicyIcon } from "@/components/legal/PolicyIcon";
import { SITE_POLICIES } from "@/lib/policies/catalog";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Layers,
  ListFilter,
  ShieldCheck,
  X,
} from "lucide-react";

export const STANDALONE_DOC_PATHS = [
  "/terms",
  "/privacy",
  "/dispute-policy",
  "/escrow-guarantee",
  "/pricing",
  "/fraud-prevention",
  "/seller/guidelines",
  "/policies",
];

export function isStandaloneDocPath(pathname?: string | null): boolean {
  if (!pathname) return false;
  return STANDALONE_DOC_PATHS.includes(pathname);
}

export interface StandaloneDocSection {
  id: string;
  label: string;
}

interface StandaloneDocLayoutProps {
  badge: string;
  title: string;
  subtitle: string;
  effectiveDate?: string;
  keyFacts?: Array<{ label: string; value: string }>;
  sections?: StandaloneDocSection[];
  children: React.ReactNode;
}

export function StandaloneDocLayout({
  badge,
  title,
  subtitle,
  effectiveDate = "November 10, 2026",
  keyFacts,
  sections,
  children,
}: StandaloneDocLayoutProps) {
  const pathname = usePathname() || "/policies";
  const [canCloseTab, setCanCloseTab] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && Boolean(window.opener)) {
      setCanCloseTab(true);
    }
  }, []);

  const hasToc = Boolean(sections && sections.length > 0);
  const containerMaxWidth = hasToc ? "max-w-5xl" : "max-w-4xl";

  const relatedPolicies = useMemo(() => {
    const currentIndex = SITE_POLICIES.findIndex((p) => p.href === pathname);
    if (currentIndex === -1) return SITE_POLICIES.slice(0, 3);
    const others = [
      ...SITE_POLICIES.slice(currentIndex + 1),
      ...SITE_POLICIES.slice(0, currentIndex),
    ];
    return others.slice(0, 3);
  }, [pathname]);

  const handleCopyUrl = async () => {
    try {
      const shareUrl =
        typeof window !== "undefined"
          ? window.location.href
          : `https://www.efootballmarket.co.ke${pathname}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div id="doc-top" className="min-h-screen bg-sx-canvas text-sx-ink flex flex-col">
      {/* Interactive Policy & Documentation Header */}
      <header className="sticky top-0 z-40 bg-sx-canvas/95 backdrop-blur-md border-b border-sx-border">
        <div
          className={`${containerMaxWidth} w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 min-w-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Logo size="sm" clickable={true} href="/" />
            <span className="hidden sm:inline-block text-sx-border select-none">/</span>
            <Link
              href="/policies"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-[11px] font-bold text-sx-ink transition-colors whitespace-nowrap"
            >
              <Layers className="w-3 h-3 text-sx-green-text" aria-hidden="true" />
              <span>Policy Hub</span>
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeToggle compact />

            <button
              type="button"
              onClick={handleCopyUrl}
              title="Copy link to this policy"
              aria-label="Copy link to this policy"
              className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-xs font-semibold text-sx-ink transition-colors cursor-pointer"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-sx-green-text" />
                  <span className="hidden sm:inline text-sx-green-text">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-sx-muted" />
                  <span className="hidden md:inline">Copy Link</span>
                </>
              )}
            </button>

            <Link
              href={pathname}
              target="_blank"
              rel="noopener noreferrer"
              title="Open this document in a new browser tab"
              className="inline-flex items-center gap-1 h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-xs font-bold text-sx-ink transition-colors whitespace-nowrap"
            >
              <span>Open Tab</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
            </Link>

            {canCloseTab ? (
              <button
                type="button"
                onClick={() => {
                  window.close();
                  setTimeout(() => {
                    window.location.href = "/";
                  }, 150);
                }}
                className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 rounded-full bg-sx-contrast hover:bg-sx-contrast-hover text-xs font-bold text-sx-contrast-fg transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close Tab</span>
              </button>
            ) : (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 sm:px-3.5 rounded-full bg-sx-contrast hover:bg-sx-contrast-hover text-xs font-bold text-sx-contrast-fg transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Marketplace</span>
                <span className="sm:hidden">Home</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Open Single-Document Body */}
      <article
        className={`flex-1 ${containerMaxWidth} w-full mx-auto px-4 sm:px-6 pt-6 pb-16 sm:pt-10 sm:pb-20 space-y-8 sm:space-y-10 min-w-0`}
      >
        {/* Cross-Policy Library Switcher */}
        <nav
          aria-label="Trust and Policy Switcher"
          className="p-2.5 rounded-2xl bg-sx-subtle border border-sx-border"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap no-scrollbar">
            <Link
              href="/policies"
              aria-current={pathname === "/policies" ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                pathname === "/policies"
                  ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                  : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:text-sx-ink hover:bg-sx-stone"
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-sx-green-text shrink-0" aria-hidden="true" />
              <span>All Policies</span>
            </Link>

            {SITE_POLICIES.map((policy) => {
              const isActive = pathname === policy.href;
              return (
                <Link
                  key={policy.id}
                  href={policy.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                    isActive
                      ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                      : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:text-sx-ink hover:bg-sx-stone"
                  }`}
                >
                  <PolicyIcon name={policy.icon} className="w-3.5 h-3.5 shrink-0" />
                  <span>{policy.shortTitle}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Document Title Block */}
        <header className="space-y-4 border-b border-sx-border pb-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-xs font-bold text-sx-green-text">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{badge}</span>
            </span>
            <span className="text-xs text-sx-muted font-mono">
              Effective: {effectiveDate}
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-sx-ink leading-[1.12]">
            {title}
          </h1>

          <p className="text-sm sm:text-base text-sx-muted leading-relaxed max-w-3xl">
            {subtitle}
          </p>

          {keyFacts && keyFacts.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
              {keyFacts.map((fact) => (
                <div
                  key={fact.label}
                  className="p-3 rounded-xl bg-sx-subtle border border-sx-border space-y-0.5"
                >
                  <div className="text-sm font-extrabold font-display text-sx-green-text">
                    {fact.value}
                  </div>
                  <div className="text-[11px] font-medium text-sx-muted leading-snug">
                    {fact.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Mobile Quick-Jump Bar */}
          {hasToc && sections && (
            <nav aria-label="Quick section jump" className="lg:hidden pt-3">
              <div className="p-3.5 rounded-2xl bg-sx-subtle border border-sx-border space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                  <ListFilter className="w-3.5 h-3.5 text-sx-green-text" />
                  <span>Jump to Section</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {sections.map((section, idx) => (
                    <a
                      key={section.id}
                      href={`#${section.id}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sx-canvas hover:bg-sx-stone border border-sx-border text-xs font-semibold text-sx-ink transition-colors"
                    >
                      <span className="text-[10px] font-mono font-bold text-sx-green-text">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span>{section.label}</span>
                    </a>
                  ))}
                </div>
              </div>
            </nav>
          )}
        </header>

        <div className={hasToc ? "lg:grid lg:grid-cols-12 lg:gap-10 lg:items-start" : ""}>
          {hasToc && sections && (
            <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-24">
              <nav
                aria-label="On this page"
                className="p-4 rounded-2xl bg-sx-subtle border border-sx-border space-y-3"
              >
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <ListFilter className="w-3.5 h-3.5 text-sx-green-text" />
                    <span>On This Page</span>
                  </span>
                  <a
                    href="#doc-top"
                    className="inline-flex items-center gap-1 text-sx-green-text hover:underline normal-case tracking-normal font-semibold"
                  >
                    <span>Top</span>
                    <ArrowUp className="w-3 h-3" />
                  </a>
                </div>
                <ol className="space-y-1">
                  {sections.map((section, idx) => (
                    <li key={section.id}>
                      <a
                        href={`#${section.id}`}
                        className="flex items-start gap-2.5 px-2.5 py-2 rounded-xl hover:bg-sx-canvas text-xs font-semibold text-sx-ink-soft hover:text-sx-ink border border-transparent hover:border-sx-border transition-colors"
                      >
                        <span className="text-[10px] font-mono font-bold text-sx-green-text pt-0.5 shrink-0">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="leading-snug">{section.label}</span>
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            </aside>
          )}

          <div
            className={`${hasToc ? "lg:col-span-8" : ""} space-y-9 text-sm sm:text-[15px] text-sx-ink-soft leading-relaxed min-w-0`}
          >
            {children}
          </div>
        </div>

        {/* Continue Reading Other Policies */}
        {pathname !== "/policies" && (
          <section
            aria-label="Related marketplace policies"
            className="pt-8 border-t border-sx-border space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-base sm:text-lg font-bold font-display text-sx-ink">
                  Explore Related Policies
                </h2>
                <p className="text-xs text-sx-muted">
                  Continue browsing marketplace rules in this view or pop any policy into its own tab.
                </p>
              </div>
              <Link
                href="/policies"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-xs font-bold text-sx-ink transition-colors"
              >
                <span>View All 7 Policies</span>
                <ArrowRight className="w-3.5 h-3.5 text-sx-green-text" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {relatedPolicies.map((policy) => (
                <div
                  key={policy.id}
                  className="p-4 rounded-2xl bg-sx-subtle border border-sx-border flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-sx-green-text">
                      <PolicyIcon name={policy.icon} className="w-3.5 h-3.5 shrink-0" />
                      <span>{policy.category}</span>
                    </div>
                    <h3 className="text-sm font-bold font-display text-sx-ink">
                      <Link href={policy.href} className="hover:text-sx-green-text transition-colors">
                        {policy.title}
                      </Link>
                    </h3>
                    <p className="text-xs text-sx-muted leading-relaxed line-clamp-3">
                      {policy.summary}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-sx-border">
                    <Link
                      href={policy.href}
                      className="inline-flex items-center gap-1 text-xs font-bold text-sx-green-text hover:underline"
                    >
                      <span>Open Policy</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                    <Link
                      href={policy.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-ink-soft hover:text-sx-ink"
                    >
                      <span>Open Tab</span>
                      <ArrowUpRight className="w-3 h-3 text-sx-green-text" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Document Footer */}
        <footer className="pt-8 border-t border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-sx-muted">
          <p>
            <strong className="text-sx-ink">eFootballMarket Kenya</strong> · Nairobi, Kenya · M-Pesa Buy Goods Till{" "}
            <strong className="text-sx-ink font-mono">1572931</strong>
          </p>
          <p className="flex flex-wrap items-center gap-3">
            <Link href="/browse" className="underline hover:text-sx-ink">
              Browse Squads
            </Link>
            <Link href="/scammer-check" className="underline hover:text-sx-ink">
              Scammer Check
            </Link>
            <a href="mailto:support@efootballmarket.co.ke" className="underline hover:text-sx-ink">
              support@efootballmarket.co.ke
            </a>
            <a
              href="https://wa.me/254105472373"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-sx-ink inline-flex items-center gap-1"
            >
              <WhatsAppIcon className="w-3.5 h-3.5 inline" />
              <span>WhatsApp Support</span>
            </a>
          </p>
        </footer>
      </article>
    </div>
  );
}
