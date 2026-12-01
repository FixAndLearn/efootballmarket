"use client";

import { useEffect, useRef, useState } from "react";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import {
  buildSupportWhatsAppUrl,
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_CHANNEL_URL,
} from "@/lib/constants/support";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  HelpCircle,
  X,
  MessageCircle,
  ShieldCheck,
  Search,
  Scale,
  Target,
  ExternalLink,
} from "lucide-react";
import { isStandaloneDocPath } from "@/components/legal/StandaloneDocLayout";
import { normalizeAppPathname } from "@/lib/layout/footerVisibility";

export function SupportHubWidget() {
  const pathname = normalizeAppPathname(usePathname());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const setSupportOpen = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("efm:support-widget-toggled", { detail: { open: nextOpen } })
      );
    }
  };

  useEffect(() => {
    const closeSupportWidget = () => setSupportOpen(false);
    window.addEventListener("efm:close-support-widget", closeSupportWidget);
    return () => window.removeEventListener("efm:close-support-widget", closeSupportWidget);
  }, []);

  useEffect(() => {
    if (!open) return;
    // The panel precedes the trigger in DOM order: move focus inside on open
    // so Tab can reach its links, and close when keyboard focus leaves it.
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onFocusIn = (e: FocusEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setSupportOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSupportOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setSupportOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open]);

  // The cookie banner is full-width on phones and sits in this widget's lane.
  // Rather than fight for the corner, step aside until consent is recorded --
  // a first-time visitor gets one unobstructed decision, then support returns.
  const [cookieSettled, setCookieSettled] = useState(false);

  useEffect(() => {
    const check = () => {
      try {
        setCookieSettled(Boolean(localStorage.getItem("efootball_cookie_consent")));
      } catch {
        setCookieSettled(true);
      }
    };

    check();
    window.addEventListener("efm:cookie-consent-settled", check);
    return () => window.removeEventListener("efm:cookie-consent-settled", check);
  }, []);

  // Hide floating help pill inside Checkout, Order Rooms, Admin Console, Auth forms & Standalone Policy pages
  if (
    isStandaloneDocPath(pathname) ||
    pathname?.startsWith("/admin") ||
    pathname?.startsWith("/pay/") ||
    pathname?.startsWith("/orders/") ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname?.startsWith("/forgot-password") ||
    pathname?.startsWith("/reset-password")
  ) {
    return null;
  }

  const whatsappHref = buildSupportWhatsAppUrl(
    "Hello eFootballMarket Support, I need help with a marketplace listing or an active escrow order."
  );

  const isListingDetail = pathname?.startsWith("/listings/");

  const toggleSupportWidget = () => {
    const nextOpen = !open;
    if (nextOpen) {
      window.dispatchEvent(new Event("efm:close-mobile-menu"));
    }
    setSupportOpen(nextOpen);
  };

  return (
    <div
      ref={rootRef}
      className={`fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 right-3 sm:right-4 z-[60] ${
        isListingDetail ? "hidden lg:block" : ""
      } ${cookieSettled ? "" : "max-md:hidden"}`}
    >
      {open && (
        <div
          id="support-desk-panel"
          ref={panelRef}
          role="dialog"
          aria-modal="false"
          aria-label="Services and Support Desk"
          className="mb-3 w-[min(340px,calc(100vw-1.5rem))] rounded-2xl bg-sx-canvas border border-sx-border shadow-xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3.5 bg-sx-stone border-b border-sx-border">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
              <div>
                <p className="text-sm font-bold text-sx-ink leading-tight">
                  Services &amp; Escrow Desk
                </p>
                <p className="text-[11px] text-sx-muted">
                  Nairobi Team · M-Pesa Till 1572931
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSupportOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="Close support menu"
              className="p-1.5 rounded-md text-sx-muted hover:text-sx-ink hover:bg-sx-elevated transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 space-y-1">
            <a
              href={SUPPORT_WHATSAPP_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start gap-2.5 px-2.5 py-2 rounded-xl bg-sx-green-tint border border-sx-green-border hover:brightness-[0.98] transition-all"
            >
              <WhatsAppIcon className="w-4 h-4 mt-0.5 shrink-0 text-sx-green-text" />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-sx-ink">
                  Join our WhatsApp Channel
                </span>
                <span className="block text-[11px] text-sx-muted leading-snug">
                  Restocks, price drops &amp; guides. No chat spam.
                </span>
              </span>
            </a>
            <Link
              href="/wanted"
              onClick={() => setSupportOpen(false)}
              className="flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-sx-stone transition-colors group"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-sx-ink">
                <Target className="w-4 h-4 text-sx-green-text shrink-0" />
                Request Custom Squad Sourcing
              </span>
              <span className="text-[11px] text-sx-muted group-hover:text-sx-ink">
                Post &rarr;
              </span>
            </Link>

            <Link
              href="/contact#my-support-cases"
              onClick={() => setSupportOpen(false)}
              className="flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-sx-stone transition-colors group"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-sx-ink">
                <MessageCircle className="w-4 h-4 text-sx-green-text shrink-0" />
                Save / Track a Support Case
              </span>
              <span className="text-[11px] text-sx-muted group-hover:text-sx-ink">
                Cases &rarr;
              </span>
            </Link>

            <Link
              href="/scammer-check"
              onClick={() => setSupportOpen(false)}
              className="flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-sx-stone transition-colors group"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-sx-ink">
                <Search className="w-4 h-4 text-sx-amber-text shrink-0" />
                Check a Trader Phone Number
              </span>
              <span className="text-[11px] text-sx-muted group-hover:text-sx-ink">
                Search &rarr;
              </span>
            </Link>

            <Link
              href="/escrow-guarantee"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setSupportOpen(false)}
              className="flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-sx-stone transition-colors group"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-sx-ink">
                <Scale className="w-4 h-4 text-sx-muted shrink-0" />
                Escrow &amp; Fee Rules
              </span>
              <span className="text-[11px] text-sx-muted group-hover:text-sx-ink">
                Read ↗
              </span>
            </Link>
          </div>

          <div className="p-3 pt-2 border-t border-sx-border bg-sx-subtle">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold transition-colors"
            >
              <WhatsAppIcon className="w-4 h-4" />
              Chat With Nairobi Desk (WhatsApp)
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
            <p className="mt-2 text-[11px] text-center text-sx-muted">
              Email: {SUPPORT_EMAIL}
            </p>
          </div>
        </div>
      )}

      <button
        ref={triggerRef}
        type="button"
        onClick={toggleSupportWidget}
        aria-expanded={open}
        aria-controls={open ? "support-desk-panel" : undefined}
        aria-label={open ? "Close Services and Help Desk" : "Open Services and Help Desk"}
        className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-sx-contrast hover:bg-sx-contrast-hover text-sx-contrast-fg text-xs font-bold shadow-lg border border-sx-border transition-colors"
      >
        {open ? (
          <>
            <X className="w-4 h-4" />
            <span>Close</span>
          </>
        ) : (
          <>
            <HelpCircle className="w-4 h-4" />
            <span>Services &amp; Help</span>
          </>
        )}
      </button>
    </div>
  );
}
