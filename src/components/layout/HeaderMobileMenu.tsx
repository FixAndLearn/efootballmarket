"use client";

import React from "react";
import Link from "next/link";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { SmartSearchBar } from "@/components/marketplace/SmartSearchBar";
import { LogOut, ShieldAlert } from "lucide-react";

interface HeaderMobileMenuProps {
  user: { email?: string | null } | null;
  profile: { username?: string | null } | null;
  isAdmin: boolean;
  onClose: () => void;
  onSignOut: () => void;
}

const MOBILE_NAV_LINKS = [
  { name: "Browse Market", href: "/browse" },
  { name: "Sell Your Squad", href: "/seller/create-listing" },
  { name: "Blog & Guides", href: "/news" },
  { name: "Scammer Check", href: "/scammer-check" },
  { name: "1v1 Tournaments", href: "/tournaments" },
  { name: "Buyer Wanted Board", href: "/wanted" },
  { name: "Compare Squads", href: "/compare" },
  { name: "How Escrow Works", href: "/escrow-guarantee" },
] as const;

export function HeaderMobileMenu({
  user,
  profile,
  isAdmin,
  onClose,
  onSignOut,
}: HeaderMobileMenuProps) {
  return (
    <div
      id="mobile-site-menu"
      aria-label="Mobile site menu"
      className="lg:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain bg-sx-canvas border-t border-sx-border px-4 pt-3 pb-5 space-y-3.5 shadow-lg"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-sx-subtle border border-sx-border">
        {user ? (
          <Link
            href="/dashboard/buyer"
            onClick={onClose}
            className="flex items-center gap-2.5 min-w-0"
          >
            <span className="w-7 h-7 rounded-full bg-sx-green flex items-center justify-center text-white font-mono font-bold text-[11px] shrink-0">
              {profile?.username ? profile.username.slice(0, 2).toUpperCase() : "ME"}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-sx-ink truncate">
                {profile?.username || user.email}
              </p>
              <p className="text-[10.5px] text-sx-muted capitalize truncate">
                {isAdmin ? "Administrator" : "Verified Member · Tap for Orders"}
              </p>
            </div>
          </Link>
        ) : (
          <span className="text-xs font-semibold text-sx-ink-soft">Display Theme</span>
        )}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-sx-muted sm:hidden">Theme</span>
          <ThemeToggle compact />
        </div>
      </div>

      <SmartSearchBar variant="mobile" onNavigate={onClose} />

      <div className="grid grid-cols-2 gap-2">
        {MOBILE_NAV_LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={onClose}
            className="px-3 py-2.5 rounded-md bg-sx-stone text-xs font-semibold text-sx-ink hover:bg-sx-elevated"
          >
            {link.name}
          </Link>
        ))}
      </div>

      <div className="pt-2 border-t border-sx-border">
        {user ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/dashboard/buyer"
                onClick={onClose}
                className="inline-flex items-center justify-center min-h-[42px] px-4 rounded-full border border-sx-border-strong bg-sx-canvas text-sx-ink text-xs font-semibold"
              >
                My Orders
              </Link>
              <Link
                href="/dashboard/seller"
                onClick={onClose}
                className="inline-flex items-center justify-center min-h-[42px] px-4 rounded-full bg-sx-contrast text-sx-contrast-fg text-xs font-semibold"
              >
                Selling Hub
              </Link>
            </div>
            {isAdmin && (
              <Link
                href="/admin"
                onClick={onClose}
                className="inline-flex w-full items-center justify-center gap-2 min-h-[42px] px-4 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs font-bold"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Admin Console</span>
              </Link>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/profile"
                onClick={onClose}
                className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-full bg-sx-stone text-sx-ink text-xs font-semibold"
              >
                Profile Settings
              </Link>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSignOut();
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-full bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/login"
              onClick={onClose}
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-full border border-sx-border-strong bg-sx-canvas text-sx-ink text-xs font-bold active:bg-sx-stone"
            >
              Log In
            </Link>
            <Link
              href="/register"
              onClick={onClose}
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-full bg-sx-green text-white text-xs font-bold active:bg-sx-green-hover"
            >
              Sign Up
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
