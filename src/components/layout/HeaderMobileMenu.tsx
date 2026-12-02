"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { SmartSearchBar } from "@/components/marketplace/SmartSearchBar";
import { LogOut, ShieldAlert, X } from "lucide-react";

interface HeaderMobileMenuProps {
  user: { email?: string | null } | null;
  profile: { username?: string | null } | null;
  isAdmin: boolean;
  onClose: () => void;
  onDismiss: () => void;
  onSignOut: () => void;
}

const MOBILE_NAV_LINKS = [
  { name: "Home", href: "/" },
  { name: "Browse Market", href: "/browse" },
  { name: "Sell Your Squad", href: "/seller/create-listing" },
  { name: "Blog & Guides", href: "/news" },
  { name: "Scammer Check", href: "/scammer-check" },
  { name: "1v1 Tournaments", href: "/tournaments" },
  { name: "Buyer Wanted Board", href: "/wanted" },
  { name: "Compare Squads", href: "/compare" },
  { name: "How Escrow Works", href: "/escrow-guarantee" },
  { name: "Support & Contact", href: "/contact" },
] as const;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function HeaderMobileMenu({
  user,
  profile,
  isAdmin,
  onClose,
  onDismiss,
  onSignOut,
}: HeaderMobileMenuProps) {
  const pathname = usePathname();
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;
    const previousHtmlOverflow = html.style.overflow;
    const previousBodyPosition = body.style.position;
    const previousBodyTop = body.style.top;
    const previousBodyWidth = body.style.width;
    // Lock even on iOS Safari without changing the scroll position. The sheet
    // itself has a separate scroll area; the page beneath stays where it was.
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });

    // aria-modal and a Tab trap alone do not prevent pointer/screen-reader
    // access to the rest of the page. Portal siblings may be safely inerted.
    const siblings = Array.from(body.children).filter(
      (element): element is HTMLElement => element instanceof HTMLElement && element.id !== "mobile-site-menu"
    );
    const previousInert = siblings.map((element) => element.inert);
    siblings.forEach((element) => { element.inert = true; });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss();
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!panelRef.current.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    // A rotated tablet should never leave an invisible dialog locking the page.
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onBreakpointChange = () => { if (desktop.matches) onClose(); };
    window.addEventListener("keydown", onKeyDown);
    desktop.addEventListener("change", onBreakpointChange);
    onBreakpointChange();
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      desktop.removeEventListener("change", onBreakpointChange);
      siblings.forEach((element, index) => { element.inert = previousInert[index]; });
      body.style.position = previousBodyPosition;
      body.style.top = previousBodyTop;
      body.style.width = previousBodyWidth;
      html.style.overflow = previousHtmlOverflow;
      // Global CSS uses smooth scrolling. Restoration must be immediate, or
      // the old page animates back into place when the dialog is dismissed.
      const previousScrollBehavior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      window.scrollTo(0, scrollY);
      html.style.scrollBehavior = previousScrollBehavior;
    };
  }, [onClose, onDismiss]);

  // A normal-flow dropdown grows the sticky header beyond the viewport and can
  // appear above the user's current scroll position. Portal out of the header:
  // the sheet stays on screen while the document keeps its exact scroll place.
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      id="mobile-site-menu"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-site-menu-title"
      className="fixed inset-0 z-[210] flex justify-end lg:hidden"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close menu by tapping outside"
        onClick={onDismiss}
        data-testid="mobile-menu-backdrop"
        className="absolute inset-0 bg-black/70 backdrop-blur-[2px]"
      />
      <section
        ref={panelRef}
        className="relative flex h-[100dvh] w-full flex-col overflow-hidden border-l border-sx-border bg-sx-canvas text-sx-ink shadow-2xl sm:max-w-[440px]"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-sx-border bg-sx-canvas px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div>
            <h2 id="mobile-site-menu-title" className="font-display text-lg font-bold">Site menu</h2>
            <p className="text-[11px] text-sx-muted">Navigate without losing your place</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close menu"
            onClick={onDismiss}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-sx-border bg-sx-stone px-3 text-xs font-bold text-sx-ink hover:bg-sx-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sx-green"
          >
            <X className="h-4 w-4" aria-hidden="true" /> Close
          </button>
        </div>

        <div
          data-testid="mobile-site-menu-scroll"
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex items-center justify-between gap-3 rounded-xl border border-sx-border bg-sx-subtle px-3 py-2.5">
            {user ? (
              <Link href="/dashboard/buyer" onClick={onClose} className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sx-green font-mono text-xs font-bold text-white">
                  {profile?.username ? profile.username.slice(0, 2).toUpperCase() : "ME"}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold text-sx-ink">{profile?.username || user.email}</span>
                  <span className="block truncate text-[11px] text-sx-muted">
                    {isAdmin ? "Administrator" : "Member · Tap for orders"}
                  </span>
                </span>
              </Link>
            ) : (
              <span className="text-xs font-semibold text-sx-ink-soft">Display theme</span>
            )}
            <ThemeToggle compact />
          </div>

          <SmartSearchBar variant="mobile" onNavigate={onClose} />

          {user ? (
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-sx-muted">Your shortcuts</h3>
              <div className="grid grid-cols-2 gap-2">
                <Link href="/dashboard/buyer" onClick={onClose}
                  className="flex min-h-[44px] items-center justify-center rounded-xl border border-sx-border-strong bg-sx-canvas px-3 text-center text-xs font-semibold text-sx-ink">
                  My Orders
                </Link>
                <Link href="/dashboard/seller" onClick={onClose}
                  className="flex min-h-[44px] items-center justify-center rounded-xl bg-sx-contrast px-3 text-center text-xs font-semibold text-sx-contrast-fg">
                  Selling Hub
                </Link>
              </div>
              {isAdmin && (
                <Link href="/admin" onClick={onClose}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sx-green-border bg-sx-green-tint px-3 text-xs font-bold text-sx-green-text">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" /> Admin Console
                </Link>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Link href="/profile" onClick={onClose}
                  className="flex min-h-[44px] items-center justify-center rounded-xl bg-sx-stone px-3 text-center text-xs font-semibold text-sx-ink">
                  Profile Settings
                </Link>
                <button type="button" onClick={() => { onClose(); onSignOut(); }}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-sx-red-border bg-sx-red-tint px-3 text-xs font-semibold text-sx-red-text">
                  <LogOut className="h-4 w-4" aria-hidden="true" /> Log Out
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Link href="/login" onClick={onClose}
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-sx-border-strong px-3 text-xs font-bold text-sx-ink">
                Log In
              </Link>
              <Link href="/register" onClick={onClose}
                className="flex min-h-[44px] items-center justify-center rounded-xl bg-sx-green px-3 text-xs font-bold text-white">
                Sign Up
              </Link>
            </div>
          )}

          <nav aria-label="Explore site" className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-sx-muted">Explore</h3>
            <div className="grid grid-cols-2 gap-2">
              {MOBILE_NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={onClose}
                  aria-current={pathname === link.href ? "page" : undefined}
                  className={`flex min-h-[44px] items-center rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    pathname === link.href
                      ? "border-sx-green-border bg-sx-green-tint text-sx-green-text"
                      : "border-sx-border bg-sx-stone text-sx-ink hover:bg-sx-elevated"
                  }`}
                >
                  {link.name}
                </Link>
              ))}
            </div>
          </nav>
        </div>
        <div className="shrink-0 border-t border-sx-border bg-sx-canvas px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onDismiss}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sx-border-strong bg-sx-stone px-4 text-sm font-bold text-sx-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sx-green"
          >
            <X className="h-4 w-4" aria-hidden="true" /> Back to page
          </button>
        </div>
      </section>
    </div>,
    document.body
  );
}
