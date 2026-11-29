"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { PolicyIcon } from "@/components/legal/PolicyIcon";
import { SITE_POLICIES, getPolicyByPath } from "@/lib/policies/catalog";
import { normalizeAppPathname } from "@/lib/layout/footerVisibility";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Layers,
  ListFilter,
  ShieldCheck,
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
  const clean = normalizeAppPathname(pathname);
  if (!clean) return false;
  return STANDALONE_DOC_PATHS.includes(clean);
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
  const pathname = normalizeAppPathname(usePathname()) || "/policies";
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string>(
    sections?.[0]?.id || ""
  );

  const currentPolicy = useMemo(() => getPolicyByPath(pathname), [pathname]);

  const { prevPolicy, nextPolicy } = useMemo(() => {
    const idx = SITE_POLICIES.findIndex((p) => p.href === pathname);
    if (idx === -1) {
      return { prevPolicy: undefined, nextPolicy: SITE_POLICIES[0] };
    }
    return {
      prevPolicy: idx > 0 ? SITE_POLICIES[idx - 1] : undefined,
      nextPolicy:
        idx < SITE_POLICIES.length - 1 ? SITE_POLICIES[idx + 1] : undefined,
    };
  }, [pathname]);

  useEffect(() => {
    if (!sections || sections.length === 0) return;
    setActiveSectionId(sections[0].id);

    const elements = sections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      { rootMargin: "-96px 0px -65% 0px", threshold: 0.05 }
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sections]);

  const hasToc = Boolean(sections && sections.length > 0);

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
    <div id="doc-top" className="w-full bg-sx-canvas text-sx-ink">
      <article className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 sm:pt-10 sm:pb-20 space-y-8 min-w-0">
        {/* Top Breadcrumb & Quick Document Utilities */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-sx-border">
          <nav
            aria-label="Policy Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-sx-muted"
          >
            <Link href="/" className="hover:text-sx-ink transition-colors">
              Marketplace
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-sx-muted" aria-hidden="true" />
            <Link href="/policies" className="hover:text-sx-ink transition-colors">
              Policies &amp; Terms
            </Link>
            {pathname !== "/policies" && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-sx-muted" aria-hidden="true" />
                <span className="font-semibold text-sx-ink">{title}</span>
              </>
            )}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyUrl}
              title="Copy link to this policy"
              aria-label="Copy link to this policy"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-xs font-semibold text-sx-ink transition-colors cursor-pointer"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-sx-green-text" />
                  <span className="text-sx-green-text">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-sx-muted" />
                  <span>Copy Link</span>
                </>
              )}
            </button>

            <Link
              href={pathname}
              target="_blank"
              rel="noopener noreferrer"
              title="Open this policy in a separate browser tab"
              className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-xs font-semibold text-sx-ink transition-colors whitespace-nowrap"
            >
              <span>Open in New Tab</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
            </Link>
          </div>
        </div>

        {/* Document Title Header */}
        <header className="space-y-5 border-b border-sx-border pb-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-xs font-bold text-sx-green-text">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{badge}</span>
            </span>
            <span className="text-xs text-sx-muted font-mono">
              Effective: {effectiveDate}
            </span>
          </div>

          <div className="space-y-2.5">
            <h1 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-sx-ink leading-[1.12]">
              {title}
            </h1>
            <p className="text-sm sm:text-base text-sx-muted leading-relaxed max-w-3xl">
              {subtitle}
            </p>
          </div>

          {keyFacts && keyFacts.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              {keyFacts.map((fact) => (
                <div
                  key={fact.label}
                  className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border space-y-0.5"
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

          {/* Plain-English At-a-Glance Summary Card */}
          {currentPolicy && pathname !== "/policies" && (
            <div className="p-4 sm:p-5 rounded-2xl bg-sx-subtle border border-sx-border space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-sx-green-text">
                  In Plain English · Key Takeaways
                </span>
                <span className="text-[11px] font-medium text-sx-muted">
                  Applies to: {currentPolicy.audience}
                </span>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {currentPolicy.keyPoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2 text-xs text-sx-ink-soft leading-relaxed"
                  >
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-sx-green-text shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Mobile Quick-Jump & Switch Policy Bar */}
          <div className="lg:hidden space-y-3 pt-1">
            {hasToc && sections && (
              <nav aria-label="Quick section jump">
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

            <nav aria-label="Switch Policy Document" className="p-2.5 rounded-2xl bg-sx-subtle border border-sx-border">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <Link
                  href="/policies"
                  aria-current={pathname === "/policies" ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                    pathname === "/policies"
                      ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                      : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:text-sx-ink"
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
                          : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:text-sx-ink"
                      }`}
                    >
                      <PolicyIcon name={policy.icon} className="w-3.5 h-3.5 shrink-0" />
                      <span>{policy.shortTitle}</span>
                    </Link>
                  );
                })}
              </div>
            </nav>
          </div>
        </header>

        {/* Stripe / Vercel-Style Two-Column Legal Layout */}
        <div className="lg:grid lg:grid-cols-12 lg:gap-10 lg:items-start">
          {/* Desktop Sticky Sidebar: Section Anchors + Policy Library */}
          <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-24 space-y-4">
            {hasToc && sections && (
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
                  {sections.map((section, idx) => {
                    const isSectionActive = activeSectionId === section.id;
                    return (
                      <li key={section.id}>
                        <a
                          href={`#${section.id}`}
                          className={`flex items-start gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            isSectionActive
                              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                              : "border-transparent text-sx-ink-soft hover:text-sx-ink hover:bg-sx-canvas hover:border-sx-border"
                          }`}
                        >
                          <span className="text-[10px] font-mono font-bold text-sx-green-text pt-0.5 shrink-0">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className="leading-snug">{section.label}</span>
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            )}

            <nav
              aria-label="Trust and Policy Directory"
              className="p-4 rounded-2xl bg-sx-subtle border border-sx-border space-y-2.5"
            >
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sx-green-text" aria-hidden="true" />
                  <span>All Policies &amp; Terms</span>
                </span>
              </div>
              <ul className="space-y-1">
                <li>
                  <Link
                    href="/policies"
                    aria-current={pathname === "/policies" ? "page" : undefined}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      pathname === "/policies"
                        ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                        : "border-transparent text-sx-ink-soft hover:text-sx-ink hover:bg-sx-canvas hover:border-sx-border"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 text-sx-green-text shrink-0" aria-hidden="true" />
                    <span>Policy Hub Overview</span>
                  </Link>
                </li>
                {SITE_POLICIES.map((policy) => {
                  const isActive = pathname === policy.href;
                  return (
                    <li key={policy.id}>
                      <Link
                        href={policy.href}
                        aria-current={isActive ? "page" : undefined}
                        className={`flex items-start gap-2 px-2.5 py-2 rounded-xl text-xs border transition-colors ${
                          isActive
                            ? "bg-sx-green-tint border-sx-green-border text-sx-green-text font-bold"
                            : "border-transparent text-sx-ink-soft hover:text-sx-ink hover:bg-sx-canvas hover:border-sx-border font-medium"
                        }`}
                      >
                        <PolicyIcon
                          name={policy.icon}
                          className="w-3.5 h-3.5 mt-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block leading-snug">{policy.title}</span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </aside>

          {/* Main Elaborated Document Body */}
          <div className="lg:col-span-8 space-y-8 text-sm sm:text-[15px] text-sx-ink-soft leading-relaxed min-w-0">
            {children}

            {/* Previous / Next Policy Pagination */}
            {pathname !== "/policies" && (prevPolicy || nextPolicy) && (
              <nav
                aria-label="Policy pagination"
                className="pt-8 border-t border-sx-border grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                {prevPolicy ? (
                  <Link
                    href={prevPolicy.href}
                    className="p-4 rounded-2xl bg-sx-subtle hover:bg-sx-stone border border-sx-border hover:border-sx-green-border transition-colors space-y-1 text-left"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                      <ArrowLeft className="w-3 h-3" />
                      <span>Previous Policy</span>
                    </span>
                    <span className="block text-sm font-bold font-display text-sx-ink">
                      {prevPolicy.title}
                    </span>
                    <span className="block text-xs text-sx-muted">
                      {prevPolicy.footerSummary}
                    </span>
                  </Link>
                ) : (
                  <Link
                    href="/policies"
                    className="p-4 rounded-2xl bg-sx-subtle hover:bg-sx-stone border border-sx-border hover:border-sx-green-border transition-colors space-y-1 text-left"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                      <ArrowLeft className="w-3 h-3" />
                      <span>Overview</span>
                    </span>
                    <span className="block text-sm font-bold font-display text-sx-ink">
                      Trust &amp; Policies Hub
                    </span>
                    <span className="block text-xs text-sx-muted">
                      Compare all 7 marketplace documents
                    </span>
                  </Link>
                )}

                {nextPolicy && (
                  <Link
                    href={nextPolicy.href}
                    className="p-4 rounded-2xl bg-sx-subtle hover:bg-sx-stone border border-sx-border hover:border-sx-green-border transition-colors space-y-1 sm:text-right"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sx-muted">
                      <span>Next Policy</span>
                      <ArrowRight className="w-3 h-3" />
                    </span>
                    <span className="block text-sm font-bold font-display text-sx-ink">
                      {nextPolicy.title}
                    </span>
                    <span className="block text-xs text-sx-muted">
                      {nextPolicy.footerSummary}
                    </span>
                  </Link>
                )}
              </nav>
            )}

            {/* Nairobi Desk Help Strip */}
            <div className="p-4 rounded-2xl bg-sx-subtle border border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-sx-muted">
              <p>
                Questions about this policy? Operated in Nairobi by{" "}
                <strong className="text-sx-ink">eFootballMarket Kenya</strong> · M-Pesa Till{" "}
                <strong className="text-sx-ink font-mono">1572931</strong>
              </p>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <a
                  href="mailto:support@efootballmarket.co.ke"
                  className="font-semibold text-sx-ink underline hover:text-sx-green-text"
                >
                  support@efootballmarket.co.ke
                </a>
                <a
                  href="https://wa.me/254105472373"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-sx-green-text underline inline-flex items-center gap-1"
                >
                  <WhatsAppIcon className="w-3.5 h-3.5 inline" />
                  <span>WhatsApp Support</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
