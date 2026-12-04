"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SITE_POLICIES } from "@/lib/policies/catalog";
import {
  normalizeAppPathname,
  shouldShowFooter,
} from "@/lib/layout/footerVisibility";

export { shouldShowFooter };

const NAIROBI_YEAR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  timeZone: "Africa/Nairobi",
});

export function Footer() {
  const pathname = normalizeAppPathname(usePathname());

  if (!shouldShowFooter(pathname)) {
    return null;
  }

  const currentYear = NAIROBI_YEAR_FORMATTER.format(new Date());

  const openCookiePreferences = () => {
    window.dispatchEvent(new CustomEvent("efm:open-cookie-banner"));
  };

  return (
    <footer
      role="contentinfo"
      aria-label="Site Footer"
      className="w-full border-t border-sx-border bg-sx-canvas text-sx-muted text-xs mt-auto"
    >
      {/* Reserve clearance below the footer content for the fixed mobile bottom
          nav (~62px) and the support launcher that floats above it, so footer
          links and "Manage cookies" scroll above those overlays and stay tappable
          on narrow screens instead of being intercepted by them. */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-44 md:py-7">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5">
          <div className="inline-flex items-center gap-2 shrink-0">
            <Link
              href="/"
              aria-label="eFootballMarket Home"
              className="inline-flex items-center opacity-85 hover:opacity-100 transition-opacity"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/efm-logo-header.webp"
                alt="eFootballMarket"
                width={20}
                height={26}
                decoding="async"
                className="h-5 w-auto object-contain select-none"
              />
            </Link>
            <span className="whitespace-nowrap">
              &copy; {currentYear} eFootballMarket Kenya
            </span>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-x-4 sm:gap-x-5 gap-y-2"
          >
            {SITE_POLICIES.map((policy) => (
              <Link
                key={policy.id}
                href={policy.href}
                className="hover:text-sx-ink hover:underline transition-colors whitespace-nowrap"
              >
                {policy.footerLabel}
              </Link>
            ))}
            <Link
              href="/policies"
              className="hover:text-sx-ink hover:underline transition-colors whitespace-nowrap"
            >
              Policies
            </Link>
            <Link
              href="/about"
              className="hover:text-sx-ink hover:underline transition-colors whitespace-nowrap"
            >
              About
            </Link>
            <Link
              href="/contact"
              className="hover:text-sx-ink hover:underline transition-colors whitespace-nowrap"
            >
              Contact
            </Link>
            <button
              type="button"
              onClick={openCookiePreferences}
              className="hover:text-sx-ink hover:underline transition-colors whitespace-nowrap cursor-pointer"
            >
              Manage cookies
            </button>
          </nav>
        </div>
      </div>
    </footer>
  );
}
